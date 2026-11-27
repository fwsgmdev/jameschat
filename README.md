# Jameschat — Modern Messaging, Simplified

A responsive, dark-themed messaging interface for conversations and file sharing.

## Features

- Start conversations and send messages.
- Attach files of any type, including images, audio, video, and documents.
- Drag and drop files into the conversation.
- Search and filter conversations.
- Use the interface on desktop or mobile.

## Run locally

Open `index.html` in a browser. No build step or dependencies are required.

## Publish with GitHub Pages

The workflow in `.github/workflows/pages.yml` enables and deploys the static app to GitHub Pages when changes are pushed to `main`. If GitHub requires it, enable Pages in repository settings and select **GitHub Actions** as the deployment source.

## Prototype limitations

This is a front-end prototype. Conversations and attachments are held in browser memory and disappear when the page is reloaded. There is no messaging server, account system, or end-to-end encryption; calling and disappearing-message controls are visual placeholders.
