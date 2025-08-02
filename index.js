const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require("baileys");
const pino = require("pino");
const fs = require("fs");
const ytdl = require("ytdl-core");
const qrcode = require("qrcode-terminal");

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState("auth_info");

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
  });

  // QR Code
  sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log("📱 Scan This QR Code:");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "close") {
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) startBot();
    }
    if (connection === "open") {
      console.log("✅ Bot Connected!");
    }
  });

  // Save credentials
  sock.ev.on("creds.update", saveCreds);

  // 📥 Message Handling
  sock.ev.on("messages.upsert", async ({ messages }) => {
    const m = messages[0];
    if (!m.message || m.key.fromMe) return;

    const sender = m.key.remoteJid;
    const msg = m.message.conversation || m.message.extendedTextMessage?.text || "";

    const text = msg.toLowerCase();

    // 📍 Commands
    if (text === ".alive") {
      await sock.sendMessage(sender, { text: "✅ Yes, I am alive!" });
    } else if (text.startsWith(".audio ")) {
      const query = text.replace(".audio ", "");
      await sendYT(sender, query, "audio", sock);
    } else if (text.startsWith(".video ")) {
      const query = text.replace(".video ", "");
      await sendYT(sender, query, "video", sock);
    } else if (text.includes("hello") || text.includes("hi")) {
      await sock.sendMessage(sender, { text: "👋 Hello! How can I help you today?" });
    } else if (text.includes("who are you")) {
      await sock.sendMessage(sender, { text: "🤖 I'm a WhatsApp bot made by OpenAI & you!" });
    } else {
      await sock.sendMessage(sender, { text: "🤖 Command not understood. Use `.audio song`, `.video song`, or `.alive`" });
    }
  });
}

// 🎵 YouTube Download Function
async function sendYT(sender, query, type, sock) {
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const res = await fetch(searchUrl);
    const html = await res.text();
    const videoIdMatch = html.match(/"videoId":"(.*?)"/);
    const videoId = videoIdMatch?.[1];

    if (!videoId) {
      await sock.sendMessage(sender, { text: "❌ Song not found!" });
      return;
    }

    const url = `https://www.youtube.com/watch?v=${videoId}`;
    const info = await ytdl.getInfo(url);

    const stream = ytdl(url, { filter: type === "audio" ? "audioonly" : "videoandaudio" });

    const filename = `temp_${type}_${Date.now()}.${type === "audio" ? "mp3" : "mp4"}`;
    const file = fs.createWriteStream(filename);

    stream.pipe(file);

    file.on("finish", async () => {
      const media = fs.readFileSync(filename);
      const mimetype = type === "audio" ? "audio/mp4" : "video/mp4";

      await sock.sendMessage(sender, {
        [type]: media,
        mimetype,
        fileName: `${query}.${type === "audio" ? "mp3" : "mp4"}`,
      });

      fs.unlinkSync(filename); // delete file
    });
  } catch (err) {
    console.error("Download error:", err);
    await sock.sendMessage(sender, { text: "❌ Error downloading!" });
  }
}

startBot();
