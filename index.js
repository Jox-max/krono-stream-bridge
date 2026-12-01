const express = require("express");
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

app.get("/stream/:id", async (req, res) => {
  try {
    const messageId = Number(req.params.id.replace(/\.mp4$/i, ""));
    if (!messageId) return res.status(400).send("ID inválido");

    const target = cachedChannel || Number(CHANNEL_ID);
    const messages = await client.getMessages(target, { ids: [messageId] });
    const msg = messages[0];
    if (!msg || !msg.media) return res.status(404).send("Video no encontrado");

    const doc = msg.media.document || msg.media.video;
    if (!doc) return res.status(404).send("El mensaje no contiene un archivo de video");

    const fileSize = Number(doc.size);
    const mimeType = doc.mimeType || "video/mp4";
    const range = req.headers.range;

    let start = 0;
    let end = fileSize - 1;
    let status = 200;

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      start = parseInt(parts[0], 10);
      end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 2 * 1024 * 1024 - 1, fileSize - 1);
      status = 206;
    }

    const chunkSize = end - start + 1;
    const headers = {
      "Content-Type": mimeType,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Cache-Control": "public, max-age=3600",
    };

    if (status === 206) {
      headers["Content-Range"] = `bytes ${start}-${end}/${fileSize}`;
    }

    res.writeHead(status, headers);
    if (req.method === "HEAD") return res.end();

    for await (const chunk of client.iterDownload({
      file: msg.media,
      offset: BigInt(start),
      limit: chunkSize,
      requestSize: 128 * 1024,
    })) {
      if (res.destroyed || res.writableEnded) break;
      res.write(chunk);
    }
    res.end();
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
