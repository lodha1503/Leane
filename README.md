# Leane

Protein bar store. One repo, two independent apps:

| Folder | What | Run |
|---|---|---|
| `backend/` | API (Node, Express, MongoDB) | `cd backend && npm install && npm run dev` (http://localhost:5050) |
| `frontend/` | Shop and admin (React, Vite) | `cd frontend && npm install && npm run dev` (http://localhost:5173) |

Each folder has its own `package.json` and `.env`. Run `npm` commands inside the folder.
Backend setup, payments and API: [backend/docs/PAYMENTS_AND_ORDERS.md](backend/docs/PAYMENTS_AND_ORDERS.md)
