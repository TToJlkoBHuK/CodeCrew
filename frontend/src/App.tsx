import { useState, useEffect } from 'react'

const TECH_ICONS = ["Python 🐍", "JavaScript 🟨", "React ⚛️", "C++ ⚙️", "Go 🐹", "SQL 🗃️", "UI/UX 🎨"]

export default function App() {
  const [userId, setUserId] = useState<number | string | null>(() => localStorage.getItem('userId'));
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [showForgotPw, setShowForgotPw] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');

  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [name, setName] = useState(''); const [role, setRole] = useState('Одиночка');
  const [githubUrl, setGithubUrl] = useState(''); const [selectedTechs, setSelectedTechs] = useState<string[]>([]);
  
  const [activeTab, setActiveTab] = useState<'swipe' | 'matches' | 'profile'>('swipe')
  const [candidates, setCandidates] = useState<any[]>([]);
  const [myMatches, setMyMatches] = useState<any[]>([]);
  const [myProfile, setMyProfile] = useState<any>(null);
  
  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [chatMsg, setChatMsg] = useState(''); const [messages, setMessages] = useState<string[]>([]);
  const [ws, setWs] = useState<WebSocket | null>(null);
  
  const [isLoading, setIsLoading] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (authMode === 'register' && !githubUrl.toLowerCase().includes('github.com/')) {
      alert("Ошибка: Ссылка должна вести на github.com");
      return;
    }

    setIsLoading(true);
    try {
      const endpoint = authMode === 'login' ? '/api/login' : '/api/register';
      const payload = authMode === 'login' ? { email, password } : { email, password, name, role, github_url: githubUrl, stack: selectedTechs.join(',') };
      
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      
      const data = await res.json();
      if (data.error) { alert(data.error); return; }
      
      setUserId(data.user_id);
      localStorage.setItem('userId', data.user_id.toString());
      
      if (data.user_id === ' ... ') { //TODO заменить на env переменную
        loadAdminData();
      } else {
        // Загружаем профиль и ленту моментально
        loadData(data.user_id);
      }
    } catch (e) {
      alert("Ошибка связи с сервером");
    } finally { 
      setIsLoading(false); 
    }
  }

  const handleForgotPw = async (e: React.FormEvent) => {
    e.preventDefault(); setIsLoading(true);
    const res = await fetch(`/api/forgot_password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: forgotEmail }) });
    const data = await res.json(); alert(data.error || data.status); setShowForgotPw(false); setIsLoading(false);
  }

  const logout = () => { 
    setUserId(null); localStorage.removeItem('userId'); setActiveTab('swipe'); setAuthMode('login');
    setEmail(''); setPassword(''); setName(''); setGithubUrl(''); setSelectedTechs([]);
    setMyProfile(null); setCandidates([]); setMyMatches([]);
  }

  const loadData = (id: any) => {
    fetch(`/api/candidates?user_id=${id}`).then(r=>r.json()).then(setCandidates);
    fetch(`/api/my_matches?user_id=${id}`).then(r=>r.json()).then(setMyMatches);
    fetch(`/api/profile?user_id=${id}`).then(r=>r.json()).then(setMyProfile);
  }
  const loadAdminData = () => fetch(`/api/admin/users`).then(r=>r.json()).then(setAdminUsers);

  useEffect(() => { if (userId && userId !== ' ... ') loadData(userId); if (userId === ' ... ') loadAdminData(); }, [userId]); //TODO заменить на env переменную
  useEffect(() => {
    if (userId && userId !== ' ... ' && !activeChatId) { //TODO заменить на env переменную
      const int = setInterval(() => fetch(`/api/my_matches?user_id=${userId}`).then(r=>r.json()).then(setMyMatches), 5000);
      return () => clearInterval(int);
    }
  }, [userId, activeChatId]);

  const handleSwipe = async (targetId: number, isLike: boolean) => {
    setCandidates(candidates.filter(c => c.user_id !== targetId));
    const res = await fetch(`/api/swipe?swiper_id=${userId}&target_id=${targetId}&is_like=${isLike}`, { method: 'POST' });
    const data = await res.json();
    if (data.status === "MATCH") alert("🎉 Мэтч! Перейдите во вкладку 'Мэтчи'.");
  }

  const saveProfile = async () => {
    await fetch(`/api/update_profile`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: userId, bio: myProfile.bio, name: myProfile.name, tech_stack: myProfile.tech_stack, github_url: myProfile.github_url, role: myProfile.role }) });
    alert("Настройки сохранены!");
  }

  const handleRegenerate = async () => {
    setIsRegenerating(true);
    try {
      const res = await fetch(`/api/regenerate_bio`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ github_url: myProfile.github_url, role: myProfile.role }) });
      const data = await res.json();
      setMyProfile({ ...myProfile, bio: data.bio });
    } finally { setIsRegenerating(false); }
  }

  const toggleProfileTech = (tech: string) => {
    let currentStack = myProfile.tech_stack ? myProfile.tech_stack.split(',') : [];
    if (currentStack.includes(tech)) currentStack = currentStack.filter((t: string) => t !== tech); else currentStack.push(tech);
    setMyProfile({ ...myProfile, tech_stack: currentStack.join(',') });
  }

  const adminDeleteUser = async (id: number) => { if(confirm("Удалить пользователя?")) { await fetch(`/api/admin/delete_user?user_id=${id}`, { method: 'POST' }); loadAdminData(); } }
  const adminWipeDB = async () => { if(confirm("ОЧИСТИТЬ ВСЮ БД?")) { await fetch(`/api/admin/wipe_db`, { method: 'POST' }); loadAdminData(); } }

  useEffect(() => {
    if (activeChatId) {
      fetch(`/api/chat/history/${activeChatId}`)
        .then(r => r.json())
        .then(data => {
          if (Array.isArray(data)) setMessages(data);
        })
        .catch(err => console.error("Ошибка загрузки истории", err));

      const socket = new WebSocket(`${window.location.protocol === 'https:'?'wss:':'ws:'}//${window.location.host}/api/ws/chat/${activeChatId}`);
      socket.onmessage = (e) => setMessages(prev => [...prev, e.data]);
      setWs(socket); 
      
      return () => { 
        socket.close(); 
        setMessages([]); 
      }
    }
  }, [activeChatId]);

  const sendMsg = () => { if(ws && chatMsg) { ws.send(`${myProfile?.name || 'Юзер'}: ${chatMsg}`); setChatMsg(''); } }

  const inputStyle = "border border-gray-300 p-3 rounded-xl bg-white text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 outline-none";

  if (userId === ' ... ') return ( //TODO заменить на env переменную
    <div className="p-8 max-w-5xl mx-auto bg-gray-50 min-h-screen">
      <div className="flex justify-between items-center mb-6"><h1 className="text-3xl font-black text-red-600">Админ-панель</h1><div><button onClick={adminWipeDB} className="bg-red-600 text-white px-4 py-2 rounded mr-4 font-bold">⚠️ ОЧИСТИТЬ БД</button><button onClick={logout} className="bg-gray-300 text-black px-4 py-2 rounded font-bold">Выйти</button></div></div>
      <div className="overflow-x-auto shadow-lg rounded-lg border border-gray-200"><table className="w-full bg-white text-left border-collapse text-gray-900"><thead><tr className="bg-gray-800 text-white"><th className="p-3">ID</th><th className="p-3">Email</th><th className="p-3">Имя</th><th className="p-3">Роль</th><th className="p-3">Действие</th></tr></thead><tbody>{adminUsers.map(u => (<tr key={u.id} className="border-t hover:bg-gray-50"><td className="p-3 font-bold">{u.id}</td><td className="p-3">{u.email}</td><td className="p-3">{u.name}</td><td className="p-3">{u.role}</td><td className="p-3 text-center"><button onClick={()=>adminDeleteUser(u.id)} className="bg-red-100 text-red-600 px-3 py-1 rounded font-bold">Удалить</button></td></tr>))}</tbody></table></div>
    </div>
  )

  if (!userId) return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4 text-gray-900">
      {showForgotPw ? (
        <div className="bg-white p-8 rounded-2xl w-full max-w-sm shadow-xl border">
          <h2 className="text-2xl font-bold mb-4 text-center">Сброс пароля</h2>
          <form onSubmit={handleForgotPw} className="flex flex-col gap-4">
            <input required type="email" value={forgotEmail} onChange={e=>setForgotEmail(e.target.value)} className={inputStyle} placeholder="Ваш Email" />
            <button disabled={isLoading} type="submit" className="bg-blue-600 text-white p-3 rounded-lg font-bold">{isLoading ? 'Отправка...' : 'Выслать пароль'}</button>
            <button type="button" onClick={()=>setShowForgotPw(false)} className="text-gray-500 mt-2 hover:underline font-medium text-center">Назад</button>
          </form>
        </div>
      ) : (
        <div className="bg-white p-8 rounded-2xl w-full max-w-md shadow-2xl border">
          <h1 className="text-4xl font-black text-center mb-8 text-blue-600">CodeCrew</h1>
          <div className="flex mb-6 bg-gray-200 p-1 rounded-xl border border-gray-300">
            <button type="button" onClick={()=>setAuthMode('login')} className={`flex-1 py-3 rounded-lg font-black transition-all text-sm ${authMode==='login'?'bg-blue-600 text-white shadow-lg':'text-gray-600 hover:bg-gray-300'}`}>🔑 Вход</button>
            <button type="button" onClick={()=>setAuthMode('register')} className={`flex-1 py-3 rounded-lg font-black transition-all text-sm ${authMode==='register'?'bg-blue-600 text-white shadow-lg':'text-gray-600 hover:bg-gray-300'}`}>✨ Новый аккаунт</button>
          </div>
          <form onSubmit={handleAuth} className="flex flex-col gap-4">
            {authMode === 'register' && <input required type="text" value={name} onChange={e=>setName(e.target.value)} className={inputStyle} placeholder="Ваше Имя" />}
            <input required type="text" value={email} onChange={e=>setEmail(e.target.value)} className={inputStyle} placeholder="Email" />
            <input required type="password" value={password} onChange={e=>setPassword(e.target.value)} className={inputStyle} placeholder="Пароль" />
            {authMode === 'register' && (
              <>
                <select value={role} onChange={e=>setRole(e.target.value)} className={inputStyle}><option value="Одиночка">Я Одиночка</option><option value="Капитан">Я Капитан</option></select>
                <input required type="url" value={githubUrl} onChange={e=>setGithubUrl(e.target.value)} className={inputStyle} placeholder="Ссылка на GitHub" />
                <div>
                  <p className="text-sm font-bold text-gray-700 mb-3">Выберите стек:</p>
                  <div className="flex flex-wrap gap-2">
                    {TECH_ICONS.map(t => (<button type="button" key={t} onClick={() => setSelectedTechs(prev => prev.includes(t) ? prev.filter(x=>x!==t) : [...prev, t])} className={`px-4 py-2 text-sm border rounded-full font-bold transition-all ${selectedTechs.includes(t) ? 'bg-blue-600 text-white shadow-md' : 'bg-gray-50 text-gray-600 border-gray-300 hover:bg-gray-200'}`}>{t}</button>))}
                  </div>
                </div>
              </>
            )}
            <button disabled={isLoading || (authMode==='register' && selectedTechs.length===0)} type="submit" className="bg-gradient-to-r from-blue-600 to-blue-500 text-white p-4 rounded-xl font-bold shadow-lg mt-4 disabled:opacity-70">{isLoading ? 'Ожидание...' : authMode === 'login' ? 'Войти' : 'Создать профиль'}</button>
            {authMode === 'login' && <p onClick={()=>setShowForgotPw(true)} className="text-center text-sm font-bold text-gray-500 mt-4 cursor-pointer hover:text-blue-600 hover:underline">Забыли пароль?</p>}
          </form>
        </div>
      )}
    </div>
  )

  if (activeChatId) return (
    <div className="max-w-2xl mx-auto min-h-screen flex flex-col bg-gray-50 md:border-x shadow-2xl text-gray-900">
      <div className="p-4 bg-white border-b flex justify-between items-center shadow-sm"><h1 className="text-xl font-bold">Чат</h1><button onClick={() => setActiveChatId(null)} className="text-blue-600 font-bold px-4 py-2 rounded-lg">← Назад</button></div>
      <div className="flex-1 p-4 overflow-y-auto flex flex-col gap-3">{messages.map((m,i)=><div key={i} className="bg-blue-500 text-white p-3 rounded-2xl w-max max-w-[85%] self-start shadow-sm">{m}</div>)}</div>
      <div className="p-4 bg-white border-t flex gap-2"><input value={chatMsg} onChange={e=>setChatMsg(e.target.value)} onKeyPress={e=>e.key==='Enter'&&sendMsg()} className={inputStyle} placeholder="Написать..." /><button onClick={sendMsg} className="bg-green-500 text-white px-8 rounded-xl font-bold">Отправить</button></div>
    </div>
  )

  return (
    <div className="max-w-md mx-auto min-h-screen bg-gray-50 flex flex-col md:shadow-2xl relative text-gray-900">
      <div className="bg-white p-4 flex gap-2 shadow-sm z-10 sticky top-0 border-b">
        <button onClick={()=>setActiveTab('swipe')} className={`flex-1 p-3 rounded-xl font-bold transition-all border ${activeTab==='swipe'?'bg-blue-50 text-blue-700 border-blue-200':'bg-white text-gray-500 border-transparent hover:bg-gray-50'}`}>🔍 Поиск</button>
        <button onClick={()=>setActiveTab('matches')} className={`flex-1 p-3 rounded-xl font-bold transition-all border relative ${activeTab==='matches'?'bg-blue-50 text-blue-700 border-blue-200':'bg-white text-gray-500 border-transparent hover:bg-gray-50'}`}>💬 Мэтчи {myMatches.length > 0 && <span className="absolute top-2 right-2 w-3 h-3 bg-red-500 rounded-full animate-pulse shadow-sm"></span>}</button>
        <button onClick={()=>setActiveTab('profile')} className={`flex-1 p-3 rounded-xl font-bold transition-all border ${activeTab==='profile'?'bg-blue-50 text-blue-700 border-blue-200':'bg-white text-gray-500 border-transparent hover:bg-gray-50'}`}>👤 Профиль</button>
      </div>

      <div className="p-4 flex-1 overflow-y-auto">
        {activeTab === 'swipe' && (
          <div className="flex flex-col gap-4 pb-10">
            <button onClick={() => loadData(userId)} className="w-full text-center text-blue-500 font-bold hover:underline py-2">↻ Обновить анкеты</button>
            {candidates.length === 0 ? <div className="text-center text-gray-400 mt-10 font-medium">Пока никого нет.</div> : 
            candidates.map(c => (
              <div key={c.user_id} className="bg-white border border-gray-200 p-6 rounded-3xl shadow-lg relative overflow-hidden"><span className="absolute top-0 right-0 bg-gray-100 text-gray-600 px-4 py-2 rounded-bl-2xl text-xs font-black uppercase">{c.role}</span><h2 className="text-2xl font-black pr-10">{c.name}</h2><a href={c.github_url} target="_blank" className="text-blue-500 text-sm hover:underline font-medium block mt-1">{c.github_url}</a><div className="mt-5 flex flex-wrap gap-2">{c.tech_stack.split(',').map((t: string) => <span key={t} className="bg-white text-blue-700 border border-blue-200 px-3 py-1 rounded-lg text-sm font-bold shadow-sm">{t}</span>)}</div><div className="mt-5 p-5 bg-gray-50 rounded-2xl text-gray-800 border border-gray-200 font-medium">«{c.bio}»</div><div className="mt-6 flex gap-3"><button onClick={()=>handleSwipe(c.user_id, false)} className="flex-1 bg-gray-100 border border-gray-200 hover:bg-red-50 text-gray-600 hover:text-red-600 py-4 rounded-2xl font-black text-lg">✕ ПРОПУСК</button><button onClick={()=>handleSwipe(c.user_id, true)} className="flex-1 bg-gradient-to-r from-green-400 to-green-500 text-white shadow-lg py-4 rounded-2xl font-black text-lg">♥ MATCH</button></div></div>
            ))}
          </div>
        )}

        {activeTab === 'matches' && (
          <div className="flex flex-col gap-4 pb-10">
            {myMatches.length === 0 ? <p className="text-center text-gray-400 mt-10 font-medium">Нет совпадений.</p> : 
            myMatches.map(m => (
              <div key={m.match_id} className="bg-white border border-gray-200 p-5 rounded-2xl shadow-md flex justify-between items-center"><div className="mr-2"><p className="font-black text-xl leading-tight">{m.name}</p><p className="text-xs font-bold text-blue-600 uppercase mt-1 bg-blue-50 inline-block px-2 py-1 rounded">{m.role}</p></div><button onClick={() => setActiveChatId(m.match_id)} className="bg-gradient-to-r from-blue-500 to-indigo-500 text-white px-5 py-3 rounded-xl font-bold shadow-md shrink-0">В чат</button></div>
            ))}
          </div>
        )}

        {activeTab === 'profile' && myProfile && (
          <div className="bg-white p-6 rounded-3xl shadow-lg flex flex-col gap-5 border border-gray-200 mb-10">
            <h2 className="text-2xl font-black text-center text-gray-900">Настройки профиля</h2>

            <div>
              <label className="text-xs font-bold text-gray-500 uppercase ml-1">Как вас зовут</label>
              <input value={myProfile.name} onChange={e=>setMyProfile({...myProfile, name: e.target.value})} className={`${inputStyle} mt-2 w-full`} />
            </div>

            <div>
              <label className="text-xs font-bold text-gray-500 uppercase ml-1">Ваша роль</label>
              <select value={myProfile.role} onChange={e=>setMyProfile({...myProfile, role: e.target.value})} className={`${inputStyle} mt-2 w-full`}>
                <option value="Одиночка">Я Одиночка</option>
                <option value="Капитан">Я Капитан</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-500 uppercase ml-1">Ссылка на GitHub</label>
              <input type="url" value={myProfile.github_url} onChange={e=>setMyProfile({...myProfile, github_url: e.target.value})} className={`${inputStyle} mt-2 w-full text-blue-600`} />
            </div>

            <div className="bg-blue-50 p-4 rounded-xl border border-blue-100 flex flex-col gap-3">
              <div className="flex justify-between items-center">
                <span className="text-xs font-black text-blue-600 uppercase tracking-wider">О себе (от ИИ)</span>
                <button onClick={handleRegenerate} disabled={isRegenerating} className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3 py-2 rounded-lg">{isRegenerating ? '⏳ Думает...' : '✨ Перегенерировать'}</button>
              </div>
              <textarea rows={5} value={myProfile.bio} onChange={e=>setMyProfile({...myProfile, bio: e.target.value})} className={`${inputStyle} w-full`} />
            </div>

            <div>
              <p className="text-xs font-bold text-gray-500 uppercase ml-1 mb-2">Редактировать стек</p>
              <div className="flex flex-wrap gap-2">
                {TECH_ICONS.map(t => (<button type="button" key={t} onClick={() => toggleProfileTech(t)} className={`px-3 py-1 text-sm border rounded-full font-bold transition-all ${myProfile.tech_stack?.split(',').includes(t) ? 'bg-blue-600 text-white shadow-md' : 'bg-gray-50 text-gray-600 border-gray-300 hover:bg-gray-100'}`}>{t}</button>))}
              </div>
            </div>

            <div className="flex flex-col gap-2 mt-2">
              <button onClick={saveProfile} className="bg-blue-600 hover:bg-blue-700 text-white p-4 rounded-xl font-black shadow-md text-lg">💾 Сохранить изменения</button>
              <button onClick={logout} className="bg-red-50 hover:bg-red-100 text-red-600 p-4 rounded-xl font-black border border-red-200">🚪 Выйти из аккаунта</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
