# CodeAlpha_ProjectManagementTool — Task 3 (Trello/Asana Clone + WebSockets Bonus)

Collaborative project management tool (**TaskFlow Boards**) built for the **CodeAlpha Full Stack Development Internship (Task 3)**.

## Features
- **Authentication System**: Salted `scryptSync` password hashing + signed bearer tokens.
- **Group Projects & Members**: Create projects with custom accent colors, track progress bars, and invite registered teammates by email.
- **Kanban Project Boards & Drag-and-Drop**: Drag task cards smoothly across `To Do`, `In Progress`, `In Review`, and `Done`.
- **Task Assignment & Metadata**: Assign tasks to project members, set priority (`low` / `medium` / `high`), labels, and due dates.
- **Task Comments**: Discuss directly inside each task modal.
- **Bonus — Real-Time Updates & Notifications (WebSockets / Socket.io)**: Live board syncing across tabs/users and persistent unread notification bell alerts whenever tasks are created, moved, assigned, or commented on.
- **Database**: SQLite (`data/pm.db`) managing `users`, `projects`, `project_members`, `tasks`, `comments`, and `notifications`.

## Quick Start
```bash
npm install
npm start
```
Open: **http://localhost:3003**

### Demo Credentials
- `demo@codealpha.tech` / `Demo@1234`
- Teammates: `meera@codealpha.tech` & `kabir@codealpha.tech` (`Demo@1234`)
