# NURSE 33 v2 — Android + iPhone

## Features
- Student mode: name + student ID, QR refreshes every 20 seconds, QR validity window is 45 seconds.
- Supervisor mode: one local supervisor PIN, attendance sessions, duplicate prevention per session, saved student directory, edit/delete records, CSV export, JSON backup/restore.
- Responsive PWA layout. Camera scanning requires HTTPS (or localhost).
- No location permission is requested. The location feature is intentionally omitted because it is unnecessary for attendance and adds privacy friction.

## Run
Requires Node.js 20+:
1. `npm install`
2. `npm run dev`
3. For production: `npm run build`; deploy `dist/` to an HTTPS static host such as Vercel or Netlify.
4. On Android Chrome: menu → Install app / Add to Home screen.
5. On iPhone Safari: Share → Add to Home Screen.

## Important security limitation
This is still a front-end prototype using localStorage. Its supervisor PIN is only a convenience lock on this browser, not secure authentication. Data exists only on the supervisor device and is not synced/backed up unless exported. The QR is time-limited and refreshed, which discourages old screenshots and casual forwarding, but it does NOT prevent a student from sharing a live QR, screen-sharing, or asking another person to display it. The QR fields are not cryptographically signed; a technically capable person can forge them. Device clocks can also be wrong.

For real attendance, connect a backend (Appwrite or Supabase) with:
- one authenticated supervisor account and role-based permissions;
- student registration/approval and unique student IDs;
- server-generated, cryptographically signed, single-use QR tokens;
- server-side expiry and session validation;
- one attendance record per student per session enforced by a database unique constraint;
- audit log for edits/deletions and backups;
- optional in-person identity check by supervisor (student card/photo list).
Even a signed rotating QR cannot prove who is physically holding the phone. The supervisor should visually verify the student when needed.
