# Jameschat

A multi-user messaging app with public email/password sign-up, unique usernames, direct messages, live updates, and private file sharing. The frontend is static; Supabase provides authentication, PostgreSQL, realtime, and file storage.

## Set up Supabase

1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql). It creates the profile, conversation, and message tables, security policies, a private file bucket, and the direct-message function.
3. In [`supabase-config.js`](./supabase-config.js), replace the placeholder values with your project's URL and **publishable** key (or legacy anon key).
   - These browser values are public. Never put a service-role or secret key in this file or the GitHub repository.
4. In Supabase **Authentication → URL Configuration**, set the site URL to `https://fwsgmdev.github.io/jameschat/` and add that URL as a redirect. Add `http://localhost:8000/` as a redirect for local testing.
5. In Supabase **Authentication → Providers**, keep Email enabled. Users can register with their email, password, and a unique username.

Row-level security restricts conversations and messages to their members. Uploaded files are private and readable only by members of the conversation.

## Run locally

Serve the folder over HTTP (ES modules don't work from a `file://` URL):

```powershell
py -m http.server 8000
```

Open `http://localhost:8000/`.

## Publish with GitHub Pages

Enable Pages for this repository under **Settings → Pages**, selecting **GitHub Actions** as the source. The workflow in `.github/workflows/pages.yml` deploys the static frontend on pushes to `main`.

## Limitations

This is a messaging MVP, not Discord: it currently supports direct conversations rather than servers/channels or group chats. Supabase project setup is required before sign-in works. Voice/video call controls are visual placeholders; messages are not end-to-end encrypted.
