import os, re, json, httpx, traceback, smtplib, string, random
from dotenv import load_dotenv
from email.mime.text import MIMEText
from fastapi import FastAPI, Depends, WebSocket, WebSocketDisconnect
from sqlalchemy import create_engine, Column, Integer, String, Boolean, ForeignKey, Text
from sqlalchemy.orm import sessionmaker, Session, declarative_base, relationship
from pydantic import BaseModel

#.env
load_dotenv()

HF_TOKEN = os.getenv("HF_TOKEN")
SMTP_SERVER = os.getenv("SMTP_SERVER")
SMTP_PORT = int(os.getenv("SMTP_PORT", 465))
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASS = os.getenv("SMTP_PASS")
DATABASE_URL = os.getenv("DATABASE_URL")

Base = declarative_base()

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True)
    password = Column(String)
    profile = relationship("Profile", back_populates="user", uselist=False)

class Profile(Base):
    __tablename__ = "profiles"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    name = Column(String)
    role = Column(String)
    github_url = Column(String, unique=True)
    tech_stack = Column(String)
    bio = Column(Text)
    user = relationship("User", back_populates="profile")

class Swipe(Base):
    __tablename__ = "swipes"
    id = Column(Integer, primary_key=True, index=True)
    swiper_id = Column(Integer, ForeignKey("users.id"))
    target_id = Column(Integer, ForeignKey("users.id"))
    is_like = Column(Boolean)

class Match(Base):
    __tablename__ = "matches"
    id = Column(Integer, primary_key=True, index=True)
    user1_id = Column(Integer, ForeignKey("users.id"))
    user2_id = Column(Integer, ForeignKey("users.id"))

class Message(Base):
    __tablename__ = "messages"
    id = Column(Integer, primary_key=True, index=True)
    match_id = Column(Integer, ForeignKey("matches.id"))
    content = Column(Text)

#sens data base
engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base.metadata.create_all(bind=engine)
app = FastAPI()

def get_db():
    db = SessionLocal()
    try: yield db
    finally: db.close()

class RegisterData(BaseModel): email: str; password: str; name: str; role: str; github_url: str; stack: str
class LoginData(BaseModel): email: str; password: str
class ForgotData(BaseModel): email: str
class UpdateProfileData(BaseModel): user_id: int; bio: str; name: str; tech_stack: str; github_url: str; role: str
class RegenData(BaseModel): github_url: str; role: str

async def scrape_github(url: str):
    try:
        async with httpx.AsyncClient() as client:
            res = await client.get(url, timeout=5.0)
            text = re.sub(r'<[^>]+>', ' ', res.text)
            return re.sub(r'\s+', ' ', text)[:1500]
    except Exception as e: return "Developer profile"

#Cascade generation AI
async def fetch_github_data(url: str):
    try:
        match = re.search(r'github\.com/([^/]+)', url)
        if not match: return "Нет данных"
        username = match.group(1)
        
        async with httpx.AsyncClient() as client:
            #find 5 repo
            repos_res = await client.get(f"https://api.github.com/users/{username}/repos?sort=updated&per_page=5", timeout=10.0)
            if repos_res.status_code != 200: return f"Профиль {username}"
            repos_data = repos_res.json()
            
            detailed_projects = []
            for repo in repos_data:
                name = repo.get('name')
                desc = repo.get('description') or "технический проект"
                lang = repo.get('language') or "Unknown"
                #project tegs
                topics = ", ".join(repo.get('topics', []))
                
                detailed_projects.append(
                    f"Проект '{name}' (Язык: {lang}, Теги: {topics}). Суть: {desc}"
                )

            summary = f"Разработчик {username}. Активные проекты: " + " | ".join(detailed_projects)
            return summary[:3000] #slice for Phi-3
            
    except Exception as e:
        return "Ошибка сбора данных с GitHub API"

#PHI-3
async def generate_profile(github_url: str, role: str):
    tech_context = await fetch_github_data(github_url)
    
    if role == "Капитан":
        prompt = f"""
        Ты - эксперт акселератора. Проанализируй данные: {tech_context}.
        Не перечисляй названия проектов. Обобщи их суть.
        Напиши от первого лица: 'Я Капитан. На хакатоне я хочу реализовать проект в сфере [ОБЛАСТЬ], так как имею опыт в [ТЕХНОЛОГИИ].'
        Пиши строго на РУССКОМ. Максимум 25 слов.
        Верни СТРОГО JSON: {{"bio": "текст"}}
        """
    else:
        prompt = f"""
        Ты - технический директор. Проанализируй данные: {tech_context}.
        Не делай список названий. Сделай вывод о специализации разработчика.
        Напиши от первого лица: 'Я разработчик, специализируюсь на [СФЕРА]. Мой опыт включает разработку [СУТЬ ПРОЕКТОВ] на {role}.'
        Пиши строго на РУССКОМ. Максимум 25 слов.
        Верни СТРОГО JSON: {{"bio": "текст"}}
        """
    
    try:
        async with httpx.AsyncClient() as client:
            res = await client.post(
                "http://127.0.0.1:11434/api/generate",
                json={
                    "model": "phi3:latest",
                    "prompt": prompt,
                    "stream": False,
                    "format": "json",
                    "options": {"num_predict": 100, "temperature": 0.4}
                },
                timeout=150.0 #2.5 minuts
            )
            data = json.loads(res.json().get("response", "{}"))
            return data.get("bio", "Профиль готов к работе.")
    except Exception:
        return "ИИ анализирует код. Попробуйте обновить через минуту."

@app.post("/register")
@app.post("/api/register")
async def register(data: RegisterData, db: Session = Depends(get_db)):
    #validation github
    if "github.com/" not in data.github_url.lower():
        return {"error": "Пожалуйста, введите корректную ссылку на профиль GitHub"}
        
    if db.query(User).filter(User.email == data.email).first(): return {"error": "Email занят"}
    if db.query(Profile).filter(Profile.github_url == data.github_url).first(): return {"error": "Этот GitHub уже используется"}
    
    user = User(email=data.email, password=data.password)
    db.add(user); db.commit(); db.refresh(user)
    
    bio = await generate_profile(data.github_url, data.role)
    db.add(Profile(user_id=user.id, name=data.name, role=data.role, github_url=data.github_url, tech_stack=data.stack, bio=bio))
    db.commit()
    return {"user_id": user.id} #ID autologin

@app.post("/login")
@app.post("/api/login")
def login(data: LoginData, db: Session = Depends(get_db)):
    if data.email == "admin" and data.password == "admin": return {"user_id": "admin"}
    user = db.query(User).filter(User.email == data.email, User.password == data.password).first()
    return {"user_id": user.id} if user else {"error": "Неверный логин или пароль"}

@app.post("/forgot_password")
@app.post("/api/forgot_password")
def forgot_password(data: ForgotData, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == data.email).first()
    if not user: return {"error": "Пользователь не найден"}
    new_pw = ''.join(random.choices(string.ascii_letters + string.digits, k=8))
    user.password = new_pw; db.commit()
    try:
        msg = MIMEText(f"Ваш новый пароль: {new_pw}")
        msg['Subject'] = 'Сброс пароля'; msg['From'] = SMTP_USER; msg['To'] = data.email
        server = smtplib.SMTP_SSL(SMTP_SERVER, SMTP_PORT)
        server.login(SMTP_USER, SMTP_PASS)
        server.send_message(msg); server.quit()
        return {"status": "Пароль отправлен на почту!"}
    except Exception as e: return {"error": f"Ошибка отправки: {e}"}

@app.post("/regenerate_bio")
@app.post("/api/regenerate_bio")
async def regenerate_bio(data: RegenData):
    new_bio = await generate_profile(data.github_url, data.role)
    return {"bio": new_bio}

@app.post("/update_profile")
@app.post("/api/update_profile")
def update_profile(data: UpdateProfileData, db: Session = Depends(get_db)):
    p = db.query(Profile).filter(Profile.user_id == data.user_id).first()
    if p: p.bio = data.bio; p.name = data.name; p.tech_stack = data.tech_stack; p.github_url = data.github_url; p.role = data.role; db.commit()
    return {"status": "OK"}

@app.get("/admin/users")
@app.get("/api/admin/users")
def admin_get_users(db: Session = Depends(get_db)): return [{"id": u.id, "email": u.email, "name": u.profile.name if u.profile else "", "role": u.profile.role if u.profile else "", "github": u.profile.github_url if u.profile else ""} for u in db.query(User).filter(User.email != "admin").all()]

@app.post("/admin/delete_user")
@app.post("/api/admin/delete_user")
def admin_delete(user_id: int, db: Session = Depends(get_db)):

    match_ids = [m.id for m in db.query(Match).filter((Match.user1_id == user_id) | (Match.user2_id == user_id)).all()]
    if match_ids:
        db.query(Message).filter(Message.match_id.in_(match_ids)).delete(synchronize_session=False)

    db.query(Match).filter((Match.user1_id == user_id) | (Match.user2_id == user_id)).delete()
    db.query(Swipe).filter((Swipe.swiper_id == user_id) | (Swipe.target_id == user_id)).delete()
    db.query(Profile).filter(Profile.user_id == user_id).delete()
    db.query(User).filter(User.id == user_id).delete(); db.commit(); return {"status": "OK"}

@app.post("/admin/wipe_db")
@app.post("/api/admin/wipe_db")
def admin_wipe(db: Session = Depends(get_db)):
    db.query(Message).delete(); db.query(Match).delete(); db.query(Swipe).delete(); db.query(Profile).delete(); db.query(User).filter(User.email != 'admin').delete(); db.commit(); return {"status": "OK"}

@app.get("/profile")
@app.get("/api/profile")
def get_profile(user_id: int, db: Session = Depends(get_db)): return db.query(Profile).filter(Profile.user_id == user_id).first()

@app.get("/candidates")
@app.get("/api/candidates")
def get_candidates(user_id: int, db: Session = Depends(get_db)):
    swiped = [s.target_id for s in db.query(Swipe).filter(Swipe.swiper_id == user_id).all()] + [user_id]
    return db.query(Profile).filter(~Profile.user_id.in_(swiped)).all()

@app.post("/swipe")
@app.post("/api/swipe")
def swipe(swiper_id: int, target_id: int, is_like: bool, db: Session = Depends(get_db)):
    db.add(Swipe(swiper_id=swiper_id, target_id=target_id, is_like=is_like)); db.commit()
    if is_like and db.query(Swipe).filter(Swipe.swiper_id==target_id, Swipe.target_id==swiper_id, Swipe.is_like==True).first():
        m = Match(user1_id=swiper_id, user2_id=target_id); db.add(m); db.commit(); return {"status": "MATCH"}
    return {"status": "OK"}

@app.get("/my_matches")
@app.get("/api/my_matches")
def get_matches(user_id: int, db: Session = Depends(get_db)):
    res = []
    for m in db.query(Match).filter((Match.user1_id == user_id) | (Match.user2_id == user_id)).all():
        other_id = m.user2_id if m.user1_id == user_id else m.user1_id
        p = db.query(Profile).filter(Profile.user_id == other_id).first()
        if p: res.append({"match_id": m.id, "partner_id": p.user_id, "name": p.name, "role": p.role})
    return res

@app.get("/chat/history/{match_id}")
@app.get("/api/chat/history/{match_id}")
def get_chat_history(match_id: int, db: Session = Depends(get_db)):
    #save message
    msgs = db.query(Message).filter(Message.match_id == match_id).all()
    return [m.content for m in msgs]

active_connections = {}
@app.websocket("/ws/chat/{match_id}")
@app.websocket("/api/ws/chat/{match_id}")
async def ws_chat(websocket: WebSocket, match_id: int, db: Session = Depends(get_db)):
    await websocket.accept()
    if match_id not in active_connections: active_connections[match_id] = []
    active_connections[match_id].append(websocket)
    try:
        while True:
            d = await websocket.receive_text()
            
            #save data base
            new_msg = Message(match_id=match_id, content=d)
            db.add(new_msg)
            db.commit()
            
            for c in active_connections[match_id]: 
                await c.send_text(d)
    except WebSocketDisconnect:
        active_connections[match_id].remove(websocket)
    except Exception as e:
        if websocket in active_connections[match_id]:
            active_connections[match_id].remove(websocket)
