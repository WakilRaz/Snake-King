# How to Publish "Snake King" Online 🌍

Since you don't have Git installed, we will use the **Manual Upload** method. It's easy!

## Step 1: Create a GitHub Repository
1.  Go to **[GitHub.com](https://github.com)** and create an account (if you haven't).
2.  Click the **(+)** icon in the top-right corner > **New Repository**.
3.  **Repository Name**: `snake-king`
4.  **Public/Private**: Choose **Public** (easier for Render to see) or **Private** (more secure).
5.  Click **Create repository**.

## Step 2: Upload Your Files
1.  Look for the link saying **"uploading an existing file"** in the "Quick setup" section.
2.  Open your project folder on your computer (`c:\Users\HP\Desktop\vs code`).
3.  **Drag and Drop** the following files/folders into the GitHub browser window:
    - `server.js`
    - `package.json`
    - The entire `public` folder
    - ⚠️ **IMPORTANT**: DO NOT upload `config.js` or `.env`. These contain your password!
4.  Wait for the files to upload.
5.  In the box at the bottom ("Commit changes"), type "Initial deploy".
6.  Click **Commit changes**.

## Step 3: Deploy on Render
1.  Go to **[Render.com](https://render.com)** and sign up with your GitHub account.
2.  Click **New +** > **Web Service**.
3.  Select your new `snake-king` repository from the list.
4.  Scrol down to **Settings**:
    - **Name**: `snake-king-game` (or unique name)
    - **Environment**: `Node`
    - **Build Command**: `npm install`
    - **Start Command**: `node server.js`
5.  **Environment Variables** (Security Step):
    - Scroll down to "Environment Variables".
    - Click **Add Environment Variable**.
    - **Key**: `MONGO_URI`
    - **Value**: (Copy your connection string from server.js line 16, or from your notes)
6.  Click **Create Web Service**.

## Step 4: Wait & Play!
- Render will start building (this takes 2-3 minutes).
- Watch the "Logs" tab. When you see `✅ Connected to MongoDB`, it works!
- Click the URL at the top left (e.g., `https://snake-king-game.onrender.com`) to play.
