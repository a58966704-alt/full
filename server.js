const express = require('express');
const http = require('http');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const db = require('./db');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production';

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Auth helpers ----------
const signToken = (user) => jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.findUserById(payload.id);
    if (!user) throw new Error('no user');
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized' });
  }
}

// ---------- REST API ----------
app.post('/api/register', async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim();
  const password = String(req.body.password || '');

  if (!/^[a-z0-9_]{3,20}$/.test(username))
    return res.status(400).json({ error: 'Username 3-20 characters ka ho (a-z, 0-9, _)' });
  if (name.length < 1 || name.length > 40)
    return res.status(400).json({ error: 'Naam 1-40 characters ka hona chahiye' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Password kam se kam 6 characters ka ho' });
  if (db.findUserByUsername(username))
    return res.status(409).json({ error: 'Ye username pehle se le liya gaya hai' });

  const passwordHash = await bcrypt.hash(password, 10);
  const user = db.createUser({ username, name, passwordHash });
  res.json({ token: signToken(user), user: db.publicUser(user) });
});

app.post('/api/login', async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.findUserByUsername(username);
  if (!user || !(await bcrypt.compare(password, user.passwordHash)))
    return res.status(401).json({ error: 'Username ya password galat hai' });
  res.json({ token: signToken(user), user: db.publicUser(user) });
});

app.get('/api/me', auth, (req, res) => res.json({ user: db.publicUser(req.user) }));

app.get('/api/users/search', auth, (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ users: [] });
  res.json({ users: db.searchUsers(q, req.user.id) });
});

app.get('/api/users/:id', auth, (req, res) => {
  const u = db.findUserById(req.params.id);
  if (!u) return res.status(404).json({ error: 'User nahi mila' });
  res.json({ user: db.publicUser(u) });
});

app.get('/api/conversations', auth, (req, res) => {
  res.json({ conversations: db.getConversations(req.user.id) });
});

app.get('/api/messages/:userId', auth, (req, res) => {
  const other = db.findUserById(req.params.userId);
  if (!other) return res.status(404).json({ error: 'User nahi mila' });
  db.markRead(req.user.id, other.id);
  res.json({ messages: db.getChat(req.user.id, other.id) });
});

// ---------- Socket.IO (real-time) ----------
const onlineCount = new Map(); // userId -> number of connected devices/tabs

io.use((socket, next) => {
  try {
    const payload = jwt.verify(socket.handshake.auth.token, JWT_SECRET);
    if (!db.findUserById(payload.id)) throw new Error('no user');
    socket.userId = payload.id;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});

io.on('connection', (socket) => {
  const uid = socket.userId;
  socket.join('user:' + uid); // same user on many devices gets all messages

  const n = (onlineCount.get(uid) || 0) + 1;
  onlineCount.set(uid, n);
  if (n === 1) io.emit('presence', { userId: uid, online: true });
  socket.emit('presence:list', [...onlineCount.keys()]);

  socket.on('message:send', (payload, ack) => {
    ack = typeof ack === 'function' ? ack : () => {};
    const to = payload && payload.to;
    const text = String((payload && payload.text) || '').trim();
    if (!text || text.length > 2000) return ack({ ok: false, error: 'Invalid message' });
    if (!to || to === uid || !db.findUserById(to)) return ack({ ok: false, error: 'Invalid user' });

    const msg = db.addMessage({ from: uid, to, text });
    io.to('user:' + to).to('user:' + uid).emit('message:new', msg);
    ack({ ok: true });
  });

  socket.on('typing', (p) => {
    if (p && p.to) io.to('user:' + p.to).emit('typing', { from: uid, typing: !!p.typing });
  });

  socket.on('chat:read', (p) => {
    if (p && p.with) db.markRead(uid, p.with);
  });

  socket.on('disconnect', () => {
    const left = (onlineCount.get(uid) || 1) - 1;
    if (left <= 0) {
      onlineCount.delete(uid);
      io.emit('presence', { userId: uid, online: false });
    } else {
      onlineCount.set(uid, left);
    }
  });
});

server.listen(PORT, () => console.log(`Chat app chal raha hai: http://localhost:${PORT}`));
