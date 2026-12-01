const express = require("express");
const fs = require("fs");
const path = require("path");
const { TelegramClient } = require("telegram");
const { StringSession } = require("telegram/sessions");

const API_ID = Number(process.env.API_ID);
const API_HASH = process.env.API_HASH;
const BOT_TOKEN = process.env.BOT_TOKEN;
const CHANNEL_ID = process.env.CHANNEL_ID;
const PORT = process.env.PORT || 3000;

const app = express();
const client = new TelegramClient(new StringSession(""), API_ID, API_HASH, {
  connectionRetries: 5,
});

let cachedChannel = null;
const downloading = new Map();

client.addEventHandler((update) => {
  if (update.chats && update.chats.length) {
    for (const chat of update.chats) {
      if (`-100${chat.id}` === String(CHANNEL_ID)) {
        cachedChannel = chat;
      }
    }
  }
});

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Range");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

app.get("/", (_, res) => {
  res.send("Krono_Anime Stream Bridge activo. Usa /stream/<message_id>.mp4");
});

async function ensureCached(messageId) {
  const filePath = path.join("/tmp", `${messageId}.mp4`);
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
    return filePath;
  }

  if (downloading.has(messageId)) {
    return downloading.get(messageId);
  }

  const task = (async () => {
    try {
      const target = cachedChannel || Number(CHANNEL_ID);
      const messages = await client.getMessages(target, { ids: [messageId] });
      const msg = messages[0];
      if (!msg || !msg.media) return null;

      const doc = msg.media.document || msg.media.video;
      if (!doc) return null;

      const tempPath = `${filePath}.part`;
      await client.downloadMedia(msg.media, {
        outputFile: tempPath,
        workers: 4,
      });
      fs.renameSync(tempPath, filePath);
      return filePath;
    } finally {
      downloading.delete(messageId);
    }
  })();

  downloading.set(messageId, task);
  return task;
}

app.get("/stream/:id", async (req, res) => {
  try {
    const messageId = Number(req.params.id.replace(/\.mp4$/i, ""));
    if (!messageId) return res.status(400).send("ID inválido");

    const filePath = await ensureCached(messageId);
    if (!filePath) return res.status(404).send("Video no encontrado");

    res.sendFile(filePath, {
      headers: {
        "Content-Type": "video/mp4",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).send("Error al transmitir el video");
  }
});

(async () => {
  await client.start({ botAuthToken: BOT_TOKEN });
  await client.getDialogs().catch(() => {});
  console.log("Bot MTProto conectado a Telegram");
  app.listen(PORT, () => console.log(`Servidor escuchando en puerto ${PORT}`));
})();
