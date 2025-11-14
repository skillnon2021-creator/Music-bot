# Discord Music Bot

## Overview
A production-ready Discord Music Bot built with Node.js that plays music from YouTube. The bot features queue management, loop modes, and robust error handling - all contained in a single file for easy deployment and maintenance.

**Status**: ✅ Bot code complete - Ready for Discord token configuration

## Features
- 🎵 YouTube playback with link and search support
- 📜 Full queue management system with metadata
- ⏯️ Playback controls (play, pause, resume, skip, stop)
- 🔁 Loop modes (track loop, queue loop, off)
- 📊 Now playing with progress bar
- 🔐 Admin-only bot status control
- ⏱️ Auto-disconnect when voice channel is empty (5 min timeout)
- ✅ Comprehensive permission validation (Connect, Speak, Embed Links)
- ❌ Robust error handling and recovery
- 🎨 Modern, clean embed messages
- 💬 Single % prefix for all commands
- 🚫 No duplicate messages

## Commands
All commands use the `%` prefix:
- `%play <song or link>` - Play music from YouTube
- `%skip` - Skip current song
- `%stop` - Stop and clear queue
- `%pause` - Pause playback
- `%resume` - Resume playback
- `%queue` - Show current queue
- `%nowplaying` - Show current song with progress
- `%loop` - Toggle loop mode (off → track → queue)
- `%setactivity <text>` - Set bot status (Admin only)
- `%help` - Show all commands

## Setup Instructions

### 1. Create Discord Bot
1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Create a new application
3. Go to "Bot" section and create a bot
4. Enable these Privileged Gateway Intents:
   - MESSAGE CONTENT INTENT (required)
   - SERVER MEMBERS INTENT
5. Copy your bot token

### 2. Add Bot Token to Replit
1. Click on "Secrets" (🔒) in the left sidebar
2. Add a new secret:
   - Key: `DISCORD_TOKEN`
   - Value: Your bot token from Discord
3. Save the secret

### 3. Invite Bot to Your Server
Use this URL (replace YOUR_CLIENT_ID with your application's client ID):
```
https://discord.com/api/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=3165184&scope=bot
```

Required permissions:
- Read Messages/View Channels
- Send Messages
- Embed Links
- Connect to Voice
- Speak in Voice

### 4. Run the Bot
Once your token is added to Secrets, the bot will start automatically!

## Architecture

### Single File Design
The entire bot is contained in `index.js` for simplicity and easy deployment. It includes:
- Discord.js client setup with required intents
- Voice connection management using @discordjs/voice
- YouTube streaming with play-dl library
- Queue system using Map for multi-server support
- Command routing and error handling

### Queue System
Each Discord server gets its own ServerQueue instance containing:
- Song queue (array of song objects with title, url, duration, requester, thumbnail)
- Current song reference
- Voice connection and audio player
- Loop mode state
- Playback status flags
- Idle timeout for auto-disconnect

### Advanced Features
- **Auto-Disconnect**: Bot automatically disconnects after 5 minutes when voice channel becomes empty (only bots remain)
- **Permission Validation**: Checks for Connect, Speak, Send Messages, and Embed Links permissions before operations
- **Admin Controls**: Server administrators can set custom bot status
- **Multi-Guild Support**: Isolated queue system for each Discord server
- **Concurrency Safe**: No race conditions when multiple users queue songs simultaneously

### Error Handling
- YouTube rate limit handling with graceful failures
- Stream error recovery with auto-skip
- Voice connection state monitoring
- Permission validation before joining channels
- Duplicate message prevention
- Voice state monitoring for empty channel detection

## Dependencies
- `discord.js` - Discord API wrapper
- `@discordjs/voice` - Voice connection handling
- `play-dl` - YouTube streaming and search
- `ffmpeg-static` - Audio processing
- `libsodium-wrappers` - Voice encryption

## Project Structure
```
.
├── index.js          # Complete bot implementation (single file)
├── package.json      # Dependencies and scripts
├── .gitignore        # Git ignore rules
└── replit.md         # This documentation
```

## Recent Changes
- 2025-11-14: Production enhancements and polish
  - Added comprehensive documentation at top of index.js
  - Implemented admin-only %setactivity command
  - Added EMBED_LINKS permission validation
  - Implemented auto-disconnect when voice channel is empty (5 min timeout)
  - Added voice state monitoring for channel occupancy
  - Enhanced permission checks (Connect, Speak, Send Messages, Embed Links)
  - Updated help command with all features
  
- 2025-11-14: Initial bot creation with all core features
  - Implemented full command set with % prefix
  - Added YouTube playback with play-dl
  - Created queue management system
  - Added loop modes (track/queue)
  - Implemented error handling and recovery
  - Added modern embed messages
  - Single-file architecture for easy deployment

## Troubleshooting

### Bot doesn't start
- Make sure `DISCORD_TOKEN` is set in Secrets
- Check the console for error messages

### Bot can't play music
- Verify bot has "Connect" and "Speak" permissions in voice channel
- Check that MESSAGE CONTENT INTENT is enabled in Discord Developer Portal
- Ensure you're in a voice channel when using commands

### Songs won't play
- YouTube links must be direct video links (not playlists)
- Some videos may be age-restricted or region-locked
- Check console for specific error messages

## Notes
- The bot automatically leaves voice channels when queue finishes or after 5 minutes of inactivity
- Auto-disconnect timeout is configurable (IDLE_TIMEOUT constant in index.js, default 5 minutes)
- Maximum 10 songs shown in queue display (shows total count)
- Default volume is set to 50%
- Loop mode persists until changed or bot stops
- %setactivity command requires Administrator permission
- Bot validates all required permissions before performing actions
