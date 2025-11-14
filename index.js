/*
 * ============================================================================
 * DISCORD MUSIC BOT - Production Ready
 * ============================================================================
 * 
 * A complete, production-ready Discord Music Bot that plays music from YouTube.
 * All functionality is contained in this single file for easy deployment.
 * 
 * FEATURES:
 * - YouTube playback (links and search queries)
 * - Queue management with metadata (title, url, duration, requester, thumbnail)
 * - Playback controls (play, pause, resume, skip, stop)
 * - Loop modes (track loop, queue loop, off)
 * - Admin-only bot status control
 * - Automatic disconnect when voice channel is empty
 * - Robust error handling and permission validation
 * - Modern embed messages with no duplicates
 * 
 * SETUP INSTRUCTIONS:
 * 
 * 1. Create Discord Application:
 *    - Go to https://discord.com/developers/applications
 *    - Create a new application
 *    - Navigate to the "Bot" section and create a bot
 *    - Copy the bot token
 * 
 * 2. Enable Required Intents:
 *    Under "Bot" → "Privileged Gateway Intents", enable:
 *    - MESSAGE CONTENT INTENT (required)
 *    - SERVER MEMBERS INTENT (recommended)
 * 
 * 3. Set Bot Token:
 *    - Add DISCORD_TOKEN to your environment secrets
 *    - In Replit: Use the Secrets (🔒) tab
 * 
 * 4. Invite Bot to Server:
 *    Use this URL (replace YOUR_CLIENT_ID with your application's client ID):
 *    https://discord.com/api/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=3165184&scope=bot
 * 
 *    Required Permissions:
 *    - Read Messages/View Channels
 *    - Send Messages
 *    - Embed Links
 *    - Connect to Voice
 *    - Speak in Voice
 * 
 * 5. Run the Bot:
 *    npm install
 *    npm start
 * 
 * COMMANDS (% prefix):
 * - %play <song or link> - Play music from YouTube
 * - %skip - Skip current song
 * - %stop - Stop and clear queue
 * - %pause - Pause playback
 * - %resume - Resume playback
 * - %queue - Show current queue
 * - %nowplaying - Show current song with progress
 * - %loop - Toggle loop mode (off → track → queue)
 * - %help - Show all commands
 * - %setactivity <text> - Set bot status (admin only)
 * 
 * DEPENDENCIES:
 * - discord.js (^14.14.1) - Discord API wrapper
 * - @discordjs/voice (^0.16.1) - Voice connection handling
 * - play-dl (^1.9.7) - YouTube streaming and search
 * - ffmpeg-static (^5.2.0) - Audio processing
 * - libsodium-wrappers (^0.7.13) - Voice encryption
 * 
 * ============================================================================
 */
const express = require('express');
const app = express();

app.get('/', (req, res) => res.send('Bot is alive!'));

// Use the port Render assigns
const port = process.env.PORT || 3000;

app.listen(port, () => {
  console.log(`✅ Keep-alive server running on port ${port}`);
});

const { Client, GatewayIntentBits, EmbedBuilder, ActivityType, PermissionFlagsBits } = require('discord.js');
const { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus, VoiceConnectionStatus, entersState, getVoiceConnection } = require('@discordjs/voice');
const play = require('play-dl');

// ============================================================================
// CONFIGURATION
// ============================================================================

const PREFIX = '%';
const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const IDLE_TIMEOUT = 300000; // 5 minutes in milliseconds (auto-disconnect when voice channel is empty)

if (!DISCORD_TOKEN) {
    console.error('❌ ERROR: DISCORD_TOKEN environment variable is not set!');
    console.log('Please add your Discord bot token to the Secrets tab.');
    process.exit(1);
}

// ============================================================================
// BOT INITIALIZATION
// ============================================================================

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
    ],
});

// ============================================================================
// SERVER QUEUE SYSTEM
// ============================================================================

// Map to store queue for each guild/server
const queues = new Map();

class ServerQueue {
    constructor(textChannel, voiceChannel) {
        this.textChannel = textChannel;
        this.voiceChannel = voiceChannel;
        this.connection = null;
        this.player = null;
        this.songs = [];
        this.currentSong = null;
        this.isPlaying = false;
        this.isPaused = false;
        this.loopMode = 'off'; // 'off', 'track', 'queue'
        this.messageSent = false; // Prevent duplicate messages
        this.idleTimeout = null; // Auto-disconnect timer
    }

    // Clear idle timeout
    clearIdleTimeout() {
        if (this.idleTimeout) {
            clearTimeout(this.idleTimeout);
            this.idleTimeout = null;
        }
    }

    // Start idle timeout for auto-disconnect
    startIdleTimeout(guild) {
        this.clearIdleTimeout();
        this.idleTimeout = setTimeout(() => {
            this.handleIdleDisconnect(guild);
        }, IDLE_TIMEOUT);
    }

    // Handle idle disconnect
    async handleIdleDisconnect(guild) {
        // Check if voice channel is actually empty (excluding bots)
        const members = this.voiceChannel.members.filter(m => !m.user.bot);
        if (members.size === 0) {
            const embed = new EmbedBuilder()
                .setColor('#FFA500')
                .setDescription('⏱️ Voice channel is empty. Disconnecting to save resources.');
            
            this.textChannel.send({ embeds: [embed] }).catch(() => {});
            
            // Clean up
            this.songs = [];
            this.currentSong = null;
            this.isPlaying = false;
            
            if (this.player) {
                this.player.stop();
            }
            
            if (this.connection) {
                this.connection.destroy();
            }
            
            queues.delete(guild.id);
        }
    }
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

// Format duration from seconds to MM:SS or HH:MM:SS
function formatDuration(seconds) {
    if (!seconds || isNaN(seconds)) return '00:00';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    
    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

// Create progress bar for now playing
function createProgressBar(current, total, length = 20) {
    if (!total || isNaN(total) || total === 0) return '▬'.repeat(length);
    const progress = Math.min(current / total, 1);
    const filled = Math.floor(progress * length);
    const empty = length - filled;
    return '▬'.repeat(filled) + '🔘' + '▬'.repeat(empty);
}

// Check if user is in a voice channel (and in same channel as bot if bot is already connected)
function checkVoiceChannel(message) {
    if (!message.member.voice.channel) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ You need to be in a voice channel to use this command!');
        message.reply({ embeds: [embed] });
        return false;
    }

    // If bot is already in a voice channel in this server, check if user is in the same channel
    const queue = queues.get(message.guild.id);
    if (queue && queue.voiceChannel && queue.voiceChannel.id !== message.member.voice.channel.id) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription(`❌ You need to be in <#${queue.voiceChannel.id}> to use this command!`);
        message.reply({ embeds: [embed] });
        return false;
    }

    return true;
}

// ============================================================================
// MUSIC PLAYBACK FUNCTIONS
// ============================================================================

// Play the next song in queue
async function playSong(guild, song) {
    const queue = queues.get(guild.id);
    if (!queue) return;

    // If no song, we're done playing
    if (!song) {
        queue.isPlaying = false;
        queue.currentSong = null;
        
        // Leave voice channel after queue finishes
        if (queue.connection) {
            queue.connection.destroy();
        }
        queues.delete(guild.id);
        
        const embed = new EmbedBuilder()
            .setColor('#00FF00')
            .setDescription('✅ Queue finished! Leaving voice channel.');
        queue.textChannel.send({ embeds: [embed] });
        return;
    }

    queue.currentSong = song;
    queue.isPlaying = true;
    queue.isPaused = false;
    queue.messageSent = false;

    try {
        // Get audio stream from YouTube
        const stream = await play.stream(song.url);
        const resource = createAudioResource(stream.stream, {
            inputType: stream.type,
            inlineVolume: true
        });

        // Set default volume to 50%
        if (resource.volume) {
            resource.volume.setVolume(0.5);
        }

        // Create audio player if it doesn't exist
        if (!queue.player) {
            queue.player = createAudioPlayer();
            queue.connection.subscribe(queue.player);

            // Handle player state changes
            queue.player.on(AudioPlayerStatus.Idle, async () => {
                // Song finished playing
                if (queue.loopMode === 'track') {
                    // Loop current track
                    await playSong(guild, queue.currentSong);
                } else {
                    // Move to next song
                    if (queue.loopMode === 'queue') {
                        // Add current song to end of queue
                        queue.songs.push(queue.currentSong);
                    }
                    const nextSong = queue.songs.shift();
                    await playSong(guild, nextSong);
                }
            });

            queue.player.on('error', async (error) => {
                console.error('Player error:', error);
                
                const embed = new EmbedBuilder()
                    .setColor('#FF0000')
                    .setDescription(`❌ Error playing: ${song.title}\nSkipping to next track...`);
                queue.textChannel.send({ embeds: [embed] });

                // Skip to next song on error
                const nextSong = queue.songs.shift();
                await playSong(guild, nextSong);
            });
        }

        // Play the audio resource
        queue.player.play(resource);

        // Send now playing message (only once)
        if (!queue.messageSent) {
            queue.messageSent = true;
            const embed = new EmbedBuilder()
                .setColor('#0099FF')
                .setTitle('🎵 Now Playing')
                .setDescription(`**[${song.title}](${song.url})**`)
                .addFields(
                    { name: 'Duration', value: formatDuration(song.duration), inline: true },
                    { name: 'Requested by', value: song.requester, inline: true }
                )
                .setThumbnail(song.thumbnail)
                .setTimestamp();

            queue.textChannel.send({ embeds: [embed] });
        }

    } catch (error) {
        console.error('Error playing song:', error);
        
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription(`❌ Failed to play: ${song.title}\nError: ${error.message}\nSkipping to next track...`);
        queue.textChannel.send({ embeds: [embed] });

        // Try next song
        const nextSong = queue.songs.shift();
        await playSong(guild, nextSong);
    }
}

// ============================================================================
// COMMAND HANDLERS
// ============================================================================

// %play command
async function handlePlay(message, args) {
    if (!checkVoiceChannel(message)) return;

    const voiceChannel = message.member.voice.channel;
    const voicePermissions = voiceChannel.permissionsFor(message.client.user);
    const textPermissions = message.channel.permissionsFor(message.client.user);

    // Check bot permissions for voice channel
    if (!voicePermissions.has(PermissionFlagsBits.Connect) || !voicePermissions.has(PermissionFlagsBits.Speak)) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ I need **Connect** and **Speak** permissions in your voice channel!');
        return message.reply({ embeds: [embed] });
    }

    // Check bot permissions for text channel (for embeds)
    if (!textPermissions.has(PermissionFlagsBits.SendMessages) || !textPermissions.has(PermissionFlagsBits.EmbedLinks)) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ I need **Send Messages** and **Embed Links** permissions in this channel!');
        return message.reply({ embeds: [embed] });
    }

    if (!args.length) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Please provide a song name or YouTube link!\nExample: `%play never gonna give you up`');
        return message.reply({ embeds: [embed] });
    }

    const query = args.join(' ');
    
    // Send searching message
    const searchEmbed = new EmbedBuilder()
        .setColor('#FFFF00')
        .setDescription(`🔍 Searching for: **${query}**`);
    const searchMsg = await message.reply({ embeds: [searchEmbed] });

    try {
        let songInfo;
        let isSearchResult = false;

        // Check if it's a YouTube URL
        if (query.includes('youtube.com') || query.includes('youtu.be')) {
            const validated = await play.validate(query);
            if (validated === 'yt_video') {
                songInfo = await play.video_info(query);
            } else {
                throw new Error('Invalid YouTube URL');
            }
        } else {
            // Search YouTube
            const searchResults = await play.search(query, { limit: 1 });
            if (!searchResults || searchResults.length === 0) {
                throw new Error('No results found');
            }
            songInfo = searchResults[0];
            isSearchResult = true;
        }

        // Create song object - handle different response structures
        const song = isSearchResult ? {
            title: songInfo.title,
            url: songInfo.url,
            duration: songInfo.durationInSec,
            thumbnail: songInfo.thumbnails[0]?.url || '',
            requester: message.author.tag
        } : {
            title: songInfo.video_details.title,
            url: songInfo.video_details.url,
            duration: songInfo.video_details.durationInSec,
            thumbnail: songInfo.video_details.thumbnails[0]?.url || '',
            requester: message.author.tag
        };

        // Get or create queue for this server
        let queue = queues.get(message.guild.id);

        if (!queue) {
            // Create new queue
            queue = new ServerQueue(message.channel, voiceChannel);
            queues.set(message.guild.id, queue);

            // Join voice channel
            queue.connection = joinVoiceChannel({
                channelId: voiceChannel.id,
                guildId: message.guild.id,
                adapterCreator: message.guild.voiceAdapterCreator,
            });

            // Handle connection state
            queue.connection.on(VoiceConnectionStatus.Ready, () => {
                console.log('Voice connection ready');
            });

            queue.connection.on(VoiceConnectionStatus.Disconnected, async () => {
                try {
                    await Promise.race([
                        entersState(queue.connection, VoiceConnectionStatus.Signalling, 5000),
                        entersState(queue.connection, VoiceConnectionStatus.Connecting, 5000),
                    ]);
                } catch (error) {
                    queue.connection.destroy();
                    queues.delete(message.guild.id);
                }
            });

            queue.songs.push(song);
            
            // Delete searching message
            await searchMsg.delete().catch(() => {});
            
            // Start playing
            await playSong(message.guild, queue.songs.shift());

        } else {
            // Add to queue
            queue.songs.push(song);
            
            // Delete searching message
            await searchMsg.delete().catch(() => {});
            
            const embed = new EmbedBuilder()
                .setColor('#00FF00')
                .setTitle('✅ Added to Queue')
                .setDescription(`**[${song.title}](${song.url})**`)
                .addFields(
                    { name: 'Duration', value: formatDuration(song.duration), inline: true },
                    { name: 'Position', value: `${queue.songs.length}`, inline: true }
                )
                .setThumbnail(song.thumbnail);
            
            message.reply({ embeds: [embed] });
        }

    } catch (error) {
        console.error('Error in play command:', error);
        
        await searchMsg.delete().catch(() => {});
        
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription(`❌ Error: ${error.message || 'Could not play that song. Please try again.'}`);
        message.reply({ embeds: [embed] });
    }
}

// %skip command
async function handleSkip(message) {
    const queue = queues.get(message.guild.id);
    
    if (!queue || !queue.isPlaying) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Nothing is currently playing!');
        return message.reply({ embeds: [embed] });
    }

    if (!checkVoiceChannel(message)) return;

    const embed = new EmbedBuilder()
        .setColor('#00FF00')
        .setDescription('⏭️ Skipped current song!');
    message.reply({ embeds: [embed] });

    // Stop current song (will trigger Idle event and play next)
    queue.player.stop();
}

// %stop command
async function handleStop(message) {
    const queue = queues.get(message.guild.id);
    
    if (!queue) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Nothing is currently playing!');
        return message.reply({ embeds: [embed] });
    }

    if (!checkVoiceChannel(message)) return;

    // Clear queue and stop playback
    queue.songs = [];
    queue.currentSong = null;
    queue.isPlaying = false;
    
    if (queue.player) {
        queue.player.stop();
    }
    
    if (queue.connection) {
        queue.connection.destroy();
    }
    
    queues.delete(message.guild.id);

    const embed = new EmbedBuilder()
        .setColor('#00FF00')
        .setDescription('⏹️ Stopped playback and cleared the queue!');
    message.reply({ embeds: [embed] });
}

// %pause command
async function handlePause(message) {
    const queue = queues.get(message.guild.id);
    
    if (!queue || !queue.isPlaying) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Nothing is currently playing!');
        return message.reply({ embeds: [embed] });
    }

    if (!checkVoiceChannel(message)) return;

    if (queue.isPaused) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Playback is already paused!');
        return message.reply({ embeds: [embed] });
    }

    queue.player.pause();
    queue.isPaused = true;

    const embed = new EmbedBuilder()
        .setColor('#00FF00')
        .setDescription('⏸️ Paused playback!');
    message.reply({ embeds: [embed] });
}

// %resume command
async function handleResume(message) {
    const queue = queues.get(message.guild.id);
    
    if (!queue || !queue.isPlaying) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Nothing is currently playing!');
        return message.reply({ embeds: [embed] });
    }

    if (!checkVoiceChannel(message)) return;

    if (!queue.isPaused) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Playback is not paused!');
        return message.reply({ embeds: [embed] });
    }

    queue.player.unpause();
    queue.isPaused = false;

    const embed = new EmbedBuilder()
        .setColor('#00FF00')
        .setDescription('▶️ Resumed playback!');
    message.reply({ embeds: [embed] });
}

// %queue command
async function handleQueue(message) {
    const queue = queues.get(message.guild.id);
    
    if (!queue || (!queue.currentSong && queue.songs.length === 0)) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ The queue is empty!');
        return message.reply({ embeds: [embed] });
    }

    let queueString = '';
    
    // Add currently playing song
    if (queue.currentSong) {
        queueString += `**Now Playing:**\n🎵 [${queue.currentSong.title}](${queue.currentSong.url})\n`;
        queueString += `Duration: ${formatDuration(queue.currentSong.duration)} | Requested by: ${queue.currentSong.requester}\n\n`;
    }

    // Add queued songs
    if (queue.songs.length > 0) {
        queueString += `**Up Next:**\n`;
        queue.songs.slice(0, 10).forEach((song, index) => {
            queueString += `**${index + 1}.** [${song.title}](${song.url})\n`;
            queueString += `Duration: ${formatDuration(song.duration)} | Requested by: ${song.requester}\n`;
        });

        if (queue.songs.length > 10) {
            queueString += `\n*...and ${queue.songs.length - 10} more song(s)*`;
        }
    }

    const embed = new EmbedBuilder()
        .setColor('#0099FF')
        .setTitle(`📜 Queue for ${message.guild.name}`)
        .setDescription(queueString)
        .addFields({ 
            name: 'Total Songs', 
            value: `${queue.songs.length + (queue.currentSong ? 1 : 0)}`, 
            inline: true 
        })
        .setFooter({ text: `Loop Mode: ${queue.loopMode.toUpperCase()}` })
        .setTimestamp();

    message.reply({ embeds: [embed] });
}

// %nowplaying command
async function handleNowPlaying(message) {
    const queue = queues.get(message.guild.id);
    
    if (!queue || !queue.currentSong || !queue.isPlaying) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Nothing is currently playing!');
        return message.reply({ embeds: [embed] });
    }

    const song = queue.currentSong;
    const currentTime = queue.player.state.resource?.playbackDuration || 0;
    const currentSeconds = Math.floor(currentTime / 1000);
    const progressBar = createProgressBar(currentSeconds, song.duration);

    const embed = new EmbedBuilder()
        .setColor('#0099FF')
        .setTitle('🎵 Now Playing')
        .setDescription(`**[${song.title}](${song.url})**`)
        .addFields(
            { name: 'Progress', value: `${progressBar}\n${formatDuration(currentSeconds)} / ${formatDuration(song.duration)}`, inline: false },
            { name: 'Requested by', value: song.requester, inline: true },
            { name: 'Loop Mode', value: queue.loopMode.toUpperCase(), inline: true },
            { name: 'Status', value: queue.isPaused ? '⏸️ Paused' : '▶️ Playing', inline: true }
        )
        .setThumbnail(song.thumbnail)
        .setTimestamp();

    message.reply({ embeds: [embed] });
}

// %loop command
async function handleLoop(message, args) {
    const queue = queues.get(message.guild.id);
    
    if (!queue) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Nothing is currently playing!');
        return message.reply({ embeds: [embed] });
    }

    if (!checkVoiceChannel(message)) return;

    // Cycle through loop modes: off -> track -> queue -> off
    if (queue.loopMode === 'off') {
        queue.loopMode = 'track';
    } else if (queue.loopMode === 'track') {
        queue.loopMode = 'queue';
    } else {
        queue.loopMode = 'off';
    }

    const loopEmojis = {
        'off': '❌',
        'track': '🔂',
        'queue': '🔁'
    };

    const loopDescriptions = {
        'off': 'Loop disabled',
        'track': 'Looping current track',
        'queue': 'Looping entire queue'
    };

    const embed = new EmbedBuilder()
        .setColor('#00FF00')
        .setDescription(`${loopEmojis[queue.loopMode]} ${loopDescriptions[queue.loopMode]}`);
    
    message.reply({ embeds: [embed] });
}

// %setactivity command (admin only)
async function handleSetActivity(message, args) {
    // Check if user has administrator permission
    if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ You need **Administrator** permission to use this command!');
        return message.reply({ embeds: [embed] });
    }

    if (!args.length) {
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Please provide a status text!\nExample: `%setactivity listening to your requests`');
        return message.reply({ embeds: [embed] });
    }

    const statusText = args.join(' ');
    
    try {
        client.user.setActivity(statusText, { type: ActivityType.Playing });
        
        const embed = new EmbedBuilder()
            .setColor('#00FF00')
            .setDescription(`✅ Bot status set to: **${statusText}**`);
        message.reply({ embeds: [embed] });
    } catch (error) {
        console.error('Error setting activity:', error);
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ Failed to set bot status!');
        message.reply({ embeds: [embed] });
    }
}

// %help command
async function handleHelp(message) {
    const embed = new EmbedBuilder()
        .setColor('#0099FF')
        .setTitle('🎵 Discord Music Bot - Help')
        .setDescription('All commands use the `%` prefix')
        .addFields(
            { name: '%play <song name or link>', value: 'Play a song or add it to the queue. Supports YouTube links and search queries.', inline: false },
            { name: '%skip', value: 'Skip the current song and play the next one in queue.', inline: false },
            { name: '%stop', value: 'Stop playback, leave voice channel, and clear the queue.', inline: false },
            { name: '%pause', value: 'Pause the current song.', inline: false },
            { name: '%resume', value: 'Resume paused playback.', inline: false },
            { name: '%queue', value: 'Display the current queue with song details.', inline: false },
            { name: '%nowplaying', value: 'Show the currently playing song with progress bar.', inline: false },
            { name: '%loop', value: 'Toggle loop mode (OFF → Track → Queue → OFF).', inline: false },
            { name: '%setactivity <text>', value: 'Set bot status (Admin only).', inline: false },
            { name: '%help', value: 'Show this help message.', inline: false }
        )
        .setFooter({ text: 'Made with ❤️ for your music enjoyment' })
        .setTimestamp();

    message.reply({ embeds: [embed] });
}

// ============================================================================
// EVENT HANDLERS
// ============================================================================

// Bot ready event
client.on('ready', () => {
    console.log(`✅ Logged in as ${client.user.tag}`);
    console.log(`🎵 Music bot is ready to rock!`);
    console.log(`📊 Serving ${client.guilds.cache.size} server(s)`);
    
    // Set bot status
    client.user.setActivity('music | %help', { type: ActivityType.Playing });
});

// Message handler
client.on('messageCreate', async (message) => {
    // Ignore bot messages and messages without prefix
    if (message.author.bot || !message.content.startsWith(PREFIX)) return;

    // Parse command and arguments
    const args = message.content.slice(PREFIX.length).trim().split(/ +/);
    const command = args.shift().toLowerCase();

    // Route to command handlers
    try {
        switch (command) {
            case 'play':
            case 'p':
                await handlePlay(message, args);
                break;
            case 'skip':
            case 's':
                await handleSkip(message);
                break;
            case 'stop':
                await handleStop(message);
                break;
            case 'pause':
                await handlePause(message);
                break;
            case 'resume':
            case 'r':
                await handleResume(message);
                break;
            case 'queue':
            case 'q':
                await handleQueue(message);
                break;
            case 'nowplaying':
            case 'np':
                await handleNowPlaying(message);
                break;
            case 'loop':
            case 'l':
                await handleLoop(message, args);
                break;
            case 'setactivity':
            case 'status':
                await handleSetActivity(message, args);
                break;
            case 'help':
            case 'h':
                await handleHelp(message);
                break;
            default:
                // Unknown command - silently ignore or optionally send help
                break;
        }
    } catch (error) {
        console.error(`Error executing command ${command}:`, error);
        
        const embed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('❌ An error occurred while executing that command!');
        
        message.reply({ embeds: [embed] }).catch(() => {});
    }
});

// Voice state update handler - Monitor for empty voice channels
client.on('voiceStateUpdate', (oldState, newState) => {
    // Get the queue for this guild
    const queue = queues.get(oldState.guild.id);
    if (!queue) return;

    // Check if someone left the bot's voice channel
    if (oldState.channelId === queue.voiceChannel.id && oldState.channelId !== newState.channelId) {
        // Someone left the channel
        const membersInChannel = queue.voiceChannel.members.filter(m => !m.user.bot);
        
        if (membersInChannel.size === 0) {
            // Channel is now empty (only bots remain), start idle timeout
            console.log(`Voice channel empty in ${oldState.guild.name}, starting idle timeout...`);
            queue.startIdleTimeout(oldState.guild);
        }
    }

    // Check if someone joined the bot's voice channel
    if (newState.channelId === queue.voiceChannel.id && oldState.channelId !== newState.channelId) {
        // Someone joined, cancel idle timeout if it was running
        if (queue.idleTimeout) {
            console.log(`User rejoined voice channel in ${newState.guild.name}, canceling idle timeout`);
            queue.clearIdleTimeout();
        }
    }
});

// Error handling
client.on('error', (error) => {
    console.error('Discord client error:', error);
});

process.on('unhandledRejection', (error) => {
    console.error('Unhandled promise rejection:', error);
});

// ============================================================================
// START THE BOT
// ============================================================================

client.login(DISCORD_TOKEN);
