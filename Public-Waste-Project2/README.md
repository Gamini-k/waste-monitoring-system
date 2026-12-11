# Public Waste Collection Monitoring System

A full-stack project based on the uploaded synopsis. Citizens can register, log in, report uncollected waste with a location, description, waste category and optional photo, and track their own reports. Administrators can see all reports and users, see report counts per user, assign workers, set priority, add notes, and update statuses.

## Features
- Separate `frontend/` and `backend/` folders.
- User registration and login with bcrypt password hashing.
- Admin-only endpoints enforced by the backend (not just hidden UI).
- Users can view only their own reports.
- Report photo uploads (JPG, PNG, WEBP; maximum 5 MB).
- GPS coordinates and accuracy are captured with user report submissions.
- GPS coordinates are reverse-geocoded to a place name and shown with the capture weekday and date/time.
- Workers must upload an after-cleaning photo with their GPS location before marking a task completed.
- Users can compare before-and-after photos, accept the work, or reject it with feedback.
- Report status workflow: Pending → Assigned → In Progress → Completed.
- Admin summary metrics and report counts per user.
- JSON file persistence for simple local demonstration.

## Requirements
- Node.js 18 or newer
- npm

## Run locally
1. Extract the ZIP.
2. Open a terminal in either the extracted project folder or its `Public-Waste-Project2` subfolder. The root folder forwards npm commands to the app workspace.
3. Install packages:
   ```bash
   npm install
   ```
4. Copy `.env.example` to `.env`.
5. Change `JWT_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `.env`. Use a long random JWT secret and a strong admin password.
6. Start the server:
   ```bash
   npm start
   ```
7. Open `http://localhost:3000` in your browser.

The Express server serves the frontend and API together, so you do not need to open the HTML files directly or use a separate frontend server.

## Default local admin account
If you do not configure `.env`, the local development defaults are:
- Email: `admin@example.com`
- Password: `ChangeThisAdminPassword123!`

**Change these credentials before using the project outside a local demo.** The admin user is created on the first server start. If an account with `ADMIN_EMAIL` already exists, it is retained; changing the environment password does not reset an existing account's password.

## Data storage
- `backend/data/db.json`: users and reports
- `backend/uploads/`: uploaded report photos

The database file is created automatically after the first admin account is initialized. Back up both the JSON database and uploaded photos.

## API overview
- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/reports` (multipart form data)
- `GET /api/reports/mine`
- `POST /api/geocode/reverse` (authenticated; sends coordinates to the configured geocoder)
- `GET /api/admin/summary` (admin only)
- `GET /api/admin/users` (admin only)
- `GET /api/admin/reports` (admin only)
- `PATCH /api/admin/reports/:id` (admin only)
- `PATCH /api/worker/tasks/:id` (worker only; multipart for completion proof)
- `PATCH /api/reports/:id/review` (report owner only)

## GPS and photo review notes
- GPS is requested from the browser at submission time. Use `http://localhost:3000` for local testing or HTTPS after deployment; browsers require a secure context and user permission. Reports are not saved unless valid GPS coordinates are received.
- If the user or worker denies location permission, the corresponding submission cannot be completed. Coordinates are stored with the report; they are not embedded into the image pixels.
- Place-name lookup sends GPS coordinates to OpenStreetMap Nominatim by default. The app caches lookups and limits requests to one per second; if lookup fails, coordinates are still saved. Place names are shown with OpenStreetMap attribution. Configure `NOMINATIM_URL` to use a Nominatim-compatible alternative; for higher-volume deployments, use a suitable provider or self-hosted geocoder. See the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/).
- A worker cannot mark a task completed without an after-cleaning photo and GPS coordinates. The report owner can accept or reject the completion and provide feedback.

## Important implementation notes
- The synopsis describes AI, GPS vehicle tracking, smart-bin sensors and route optimization as possible future enhancements. Those advanced features are **not implemented** in this baseline website.
- Notifications are currently displayed through report details/status in the dashboard; email/SMS delivery is not configured.
- This starter stores data in a JSON file to keep setup straightforward for a college project demo. For production or multiple concurrent users, replace it with a database such as PostgreSQL/MySQL and add deployment-specific security, backups, HTTPS, monitoring and upload scanning.
- Photo uploads are restricted by file size and declared MIME type; production deployments should also verify file contents.


## Worker module and assignment notifications
- Homepage **Worker** link opens worker login; registration is at `worker-register.html`. The **Admin** link opens `admin-login.html`; user login is at `login.html`.
- Worker registration creates a worker role, separate from normal users and admin.
- User, worker, and admin accounts sign in through their separate pages: `login.html`, `worker-login.html`, and `admin-login.html`. Each login module accepts only its matching account role.
- Admin assigns a report by entering the worker's registered full name exactly in the Assigned worker field and saving the report as Assigned.
- The worker dashboard checks for new assignments every 15 seconds while open and shows an in-dashboard notification/toast. Email/SMS/browser push notifications are not included.
- Worker can update assigned tasks to In Progress or Completed.
- Run `npm install` and `npm start` from the folder containing `package.json`.
