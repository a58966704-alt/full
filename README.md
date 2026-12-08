# 💬 Realtime Chat App (Node.js + Socket.IO)

Features
- Account banana (Register) aur Login (JWT + bcrypt password hashing)
- Alag-alag device/browser se login karke chat
- Search bar se username ya naam se user dhundhna
- Real-time 1-to-1 messaging (Socket.IO), page refresh ki zarurat nahi
- Online/offline status, typing indicator, unread message badge
- Chat history save hoti hai (data/db.json)
- Mobile responsive UI

## Chalane ka tarika
1. Node.js (v18+) install karein: https://nodejs.org
2. Project folder me terminal kholein:
   ```
   npm install
   npm start
   ```
3. Browser me kholein: http://localhost:3000

## Alag device se test karna (same WiFi)
1. Apne computer ka local IP nikalein (Windows: `ipconfig`, Mac/Linux: `ifconfig`), jaise 192.168.1.5
2. Dusre phone/laptop ke browser me kholein: `http://192.168.1.5:3000`
3. Dono jagah alag account banayein, ek se doosre ko search karein aur chat karein.

Internet par sabke liye chalane ke liye project ko Render / Railway / VPS par deploy karein.

## Security / Production notes
- `JWT_SECRET` environment variable zaroor set karein:
  - Linux/Mac: `JWT_SECRET=koi_lamba_random_secret npm start`
  - Windows (PowerShell): `$env:JWT_SECRET="koi_lamba_random_secret"; npm start`
- Production me HTTPS use karein.
- Zyada users ke liye `db.js` ko MongoDB/PostgreSQL se replace karein (functions ka interface wahi rakhein).

## Folder structure
```
chat-app/
├── server.js        # Express REST API + Socket.IO
├── db.js            # File-based database
├── package.json
├── data/db.json     # (auto-create) users & messages
└── public/
    ├── index.html   # UI
    ├── style.css
    └── app.js       # Frontend logic
```

## API
| Method | URL | Kaam |
|---|---|---|
| POST | /api/register | Naya account |
| POST | /api/login | Login |
| GET | /api/me | Apni profile |
| GET | /api/users/search?q= | User search |
| GET | /api/conversations | Recent chats |
| GET | /api/messages/:userId | Kisi ke saath chat history |

Socket events: `message:send`, `message:new`, `typing`, `chat:read`, `presence`, `presence:list`
