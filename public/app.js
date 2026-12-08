const $ = (s) => document.querySelector(s);

let token = localStorage.getItem('token');
let me = null;
let socket = null;
let active = null;                 // currently open chat partner {id, username, name}
const convos = new Map();          // partnerId -> {user, last, unread}
const online = new Set();
let searchTerm = '';
let searchTimer = null;
let typingTimer = null;
let typingSent = false;
let mode = 'login';

// ---------- helpers ----------
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Kuch galat ho gaya');
  return data;
}
const initial = (name) => (name || '?').trim().charAt(0);
const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---------- auth UI ----------
function setMode(m) {
  mode = m;
  $('#tab-login').classList.toggle('active', m === 'login');
  $('#tab-register').classList.toggle('active', m === 'register');
  $('#a-name').classList.toggle('hidden', m === 'login');
  $('#a-submit').textContent = m === 'login' ? 'Login' : 'Account banayein';
  $('#a-error').textContent = '';
}
$('#tab-login').onclick = () => setMode('login');
$('#tab-register').onclick = () => setMode('register');

async function submitAuth() {
  $('#a-error').textContent = '';
  try {
    const body = { username: $('#a-username').value, password: $('#a-password').value };
    if (mode === 'register') body.name = $('#a-name').value;
    const data = await api(mode === 'login' ? '/login' : '/register', { method: 'POST', body });
    token = data.token;
    localStorage.setItem('token', token);
    me = data.user;
    start();
  } catch (e) {
    $('#a-error').textContent = e.message;
  }
}
$('#a-submit').onclick = submitAuth;
['#a-name', '#a-username', '#a-password'].forEach((s) =>
  $(s).addEventListener('keydown', (e) => e.key === 'Enter' && submitAuth())
);

$('#logout').onclick = () => {
  localStorage.removeItem('token');
  token = null; me = null; active = null;
  if (socket) socket.disconnect();
  convos.clear(); online.clear();
  $('#app').classList.add('hidden');
  $('#auth-screen').classList.remove('hidden');
};

// ---------- start app ----------
async function start() {
  $('#auth-screen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#me-name').textContent = me.name;
  $('#me-username').textContent = '@' + me.username;
  $('#me-avatar').textContent = initial(me.name);
  $('#chat-box').classList.add('hidden');
  $('#empty').classList.remove('hidden');
  $('#app').classList.remove('chat-open');

  connectSocket();
  const { conversations } = await api('/conversations');
  conversations.forEach((c) => convos.set(c.user.id, c));
  renderList();
}

function connectSocket() {
  if (socket) socket.disconnect();
  socket = io({ auth: { token } });

  socket.on('connect_error', (err) => {
    if (err.message === 'unauthorized') $('#logout').click();
  });

  socket.on('presence:list', (ids) => {
    online.clear();
    ids.forEach((id) => online.add(id));
    renderList(); renderHeader();
  });
  socket.on('presence', ({ userId, online: isOn }) => {
    isOn ? online.add(userId) : online.delete(userId);
    renderList(); renderHeader();
  });

  socket.on('message:new', async (msg) => {
    const partnerId = msg.from === me.id ? msg.to : msg.from;
    let c = convos.get(partnerId);
    if (!c) {
      try {
        const { user } = await api('/users/' + partnerId);
        c = { user, last: msg, unread: 0 };
      } catch { return; }
    }
    c.last = msg;
    convos.set(partnerId, c);

    if (active && active.id === partnerId) {
      appendMessage(msg);
      if (msg.from !== me.id) socket.emit('chat:read', { with: partnerId });
      c.unread = 0;
    } else if (msg.from !== me.id) {
      c.unread++;
    }
    renderList();
  });

  socket.on('typing', ({ from, typing }) => {
    if (active && active.id === from) $('#typing').textContent = typing ? active.name + ' likh raha hai…' : '';
  });
}

// ---------- sidebar ----------
function renderList() {
  const list = $('#list');
  list.innerHTML = '';
  if (searchTerm) return; // search results are rendered by doSearch()

  const items = [...convos.values()].sort((a, b) => b.last.createdAt - a.last.createdAt);
  if (!items.length) {
    list.appendChild(el('div', 'none', 'Abhi koi chat nahi hai. Upar search karke kisi ko dhundhein.'));
    return;
  }
  items.forEach((c) => list.appendChild(buildItem(c.user, c)));
}

function buildItem(user, c) {
  const item = el('div', 'item' + (active && active.id === user.id ? ' active' : ''));
  const av = el('div', 'avatar' + (online.has(user.id) ? ' online' : ''), initial(user.name));
  const meta = el('div', 'meta');
  const row = el('div', 'row');
  row.appendChild(el('b', '', user.name));
  if (c) row.appendChild(el('span', '', fmtTime(c.last.createdAt)));
  meta.appendChild(row);
  const row2 = el('div', 'row');
  const preview = c ? (c.last.from === me.id ? 'Aap: ' : '') + c.last.text : '@' + user.username;
  row2.appendChild(el('div', 'preview', preview));
  if (c && c.unread) row2.appendChild(el('div', 'badge', c.unread));
  meta.appendChild(row2);
  item.append(av, meta);
  item.onclick = () => openChat(user);
  return item;
}

$('#search').addEventListener('input', (e) => {
  searchTerm = e.target.value.trim();
  clearTimeout(searchTimer);
  if (!searchTerm) return renderList();
  searchTimer = setTimeout(doSearch, 250);
});

async function doSearch() {
  const q = searchTerm;
  try {
    const { users } = await api('/users/search?q=' + encodeURIComponent(q));
    if (q !== searchTerm) return; // outdated response
    const list = $('#list');
    list.innerHTML = '';
    if (!users.length) return list.appendChild(el('div', 'none', 'Koi user nahi mila'));
    list.appendChild(el('div', 'list-title', 'Search results'));
    users.forEach((u) => list.appendChild(buildItem(u, convos.get(u.id))));
  } catch (e) { /* ignore */ }
}

// ---------- chat panel ----------
async function openChat(user) {
  active = user;
  $('#empty').classList.add('hidden');
  $('#chat-box').classList.remove('hidden');
  $('#app').classList.add('chat-open');
  $('#typing').textContent = '';
  $('#messages').innerHTML = '';
  renderHeader();

  try {
    const { messages } = await api('/messages/' + user.id);
    if (!active || active.id !== user.id) return;
    messages.forEach(appendMessage);
  } catch (e) { alert(e.message); }

  const c = convos.get(user.id);
  if (c) c.unread = 0;
  socket.emit('chat:read', { with: user.id });
  if (searchTerm) {            // clear search after selecting a user
    $('#search').value = ''; searchTerm = '';
  }
  renderList();
  $('#msg-input').focus();
}

function renderHeader() {
  if (!active) return;
  $('#c-name').textContent = active.name;
  $('#c-avatar').textContent = initial(active.name);
  const isOn = online.has(active.id);
  $('#c-avatar').classList.toggle('online', isOn);
  $('#c-status').textContent = isOn ? 'online' : '@' + active.username;
}

function appendMessage(m) {
  const box = $('#messages');
  const b = el('div', 'bubble ' + (m.from === me.id ? 'mine' : 'theirs'));
  b.appendChild(document.createTextNode(m.text));
  b.appendChild(el('time', '', fmtTime(m.createdAt)));
  box.appendChild(b);
  box.scrollTop = box.scrollHeight;
}

$('#back').onclick = () => {
  active = null;
  $('#app').classList.remove('chat-open');
  renderList();
};

function sendMessage() {
  const input = $('#msg-input');
  const text = input.value.trim();
  if (!text || !active) return;
  socket.emit('message:send', { to: active.id, text }, (res) => {
    if (!res.ok) alert(res.error || 'Message send nahi hua');
  });
  input.value = '';
  stopTyping();
}
$('#send').onclick = sendMessage;
$('#msg-input').addEventListener('keydown', (e) => e.key === 'Enter' && sendMessage());

// typing indicator
function stopTyping() {
  clearTimeout(typingTimer);
  if (typingSent && active) socket.emit('typing', { to: active.id, typing: false });
  typingSent = false;
}
$('#msg-input').addEventListener('input', () => {
  if (!active) return;
  if (!typingSent) { socket.emit('typing', { to: active.id, typing: true }); typingSent = true; }
  clearTimeout(typingTimer);
  typingTimer = setTimeout(stopTyping, 1500);
});

// ---------- boot ----------
(async function boot() {
  setMode('login');
  if (token) {
    try {
      const data = await api('/me');
      me = data.user;
      return start();
    } catch { localStorage.removeItem('token'); token = null; }
  }
  $('#auth-screen').classList.remove('hidden');
})();
