// Simple file-based database (no external DB install needed).
// Data is stored in data/db.json. For production, swap this with MongoDB/PostgreSQL.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, 'data', 'db.json');
let data = { users: [], messages: [] };
let timer = null;

function load() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  if (fs.existsSync(FILE)) {
    try {
      data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    } catch (e) {
      console.error('db.json read error, starting fresh:', e.message);
    }
  }
}

function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const tmp = FILE + '.tmp';
    fs.writeFile(tmp, JSON.stringify(data), (err) => {
      if (!err) fs.rename(tmp, FILE, () => {});
    });
  }, 100);
}

const publicUser = (u) => (u ? { id: u.id, username: u.username, name: u.name } : null);

function createUser({ username, name, passwordHash }) {
  const user = {
    id: crypto.randomUUID(),
    username,
    name,
    passwordHash,
    createdAt: Date.now(),
  };
  data.users.push(user);
  save();
  return user;
}

const findUserById = (id) => data.users.find((u) => u.id === id);
const findUserByUsername = (username) => data.users.find((u) => u.username === username);

function searchUsers(q, excludeId, limit = 20) {
  q = q.toLowerCase();
  return data.users
    .filter((u) => u.id !== excludeId && (u.username.includes(q) || u.name.toLowerCase().includes(q)))
    .slice(0, limit)
    .map(publicUser);
}

function addMessage({ from, to, text }) {
  const msg = { id: crypto.randomUUID(), from, to, text, createdAt: Date.now(), read: false };
  data.messages.push(msg);
  save();
  return msg;
}

function getChat(a, b, limit = 300) {
  return data.messages
    .filter((m) => (m.from === a && m.to === b) || (m.from === b && m.to === a))
    .slice(-limit);
}

function markRead(me, partner) {
  let changed = false;
  for (const m of data.messages) {
    if (m.from === partner && m.to === me && !m.read) {
      m.read = true;
      changed = true;
    }
  }
  if (changed) save();
}

function getConversations(me) {
  const map = new Map();
  for (const m of data.messages) {
    if (m.from !== me && m.to !== me) continue;
    const partner = m.from === me ? m.to : m.from;
    const c = map.get(partner) || { last: null, unread: 0 };
    c.last = m;
    if (m.to === me && !m.read) c.unread++;
    map.set(partner, c);
  }
  return [...map.entries()]
    .map(([pid, c]) => ({ user: publicUser(findUserById(pid)), last: c.last, unread: c.unread }))
    .filter((c) => c.user)
    .sort((x, y) => y.last.createdAt - x.last.createdAt);
}

load();

module.exports = {
  publicUser, createUser, findUserById, findUserByUsername,
  searchUsers, addMessage, getChat, markRead, getConversations,
};
