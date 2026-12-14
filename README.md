# Astra
Web Interface for Hermes

## Preview the UI without a backend

```sh
cd frontend
npm run dev:mock
```

Every `/api` call is answered in the browser from invented data in `frontend/src/dev/mock/`, so no backend, `HERMES_HOME` or `state.db` is needed. Two chats are live when the page loads: **Homelab restarts overnight** runs steps and stops for an approval, and **Plex transcoding settings** waits on a question. Messages you send get a canned reply with tool steps. Steer, Stop, answers and approvals all work. Data resets on reload. Production builds never include this code.
