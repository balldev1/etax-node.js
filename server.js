require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const multer = require("multer");
const sharp = require("sharp");
const Tesseract = require("tesseract.js");
const path = require("path");
const fs = require("fs");
const { v4: uuid } = require("uuid");

const Receipt = require("./models/Receipt");

const app = express();
app.use(cors());
app.use(express.json());

/* ============================= */
/* MongoDB */
/* ============================= */
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB Connected"))
  .catch((err) => console.log("Mongo Error:", err));

/* ============================= */
/* Upload Setup */
/* ============================= */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const uploadDir = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

/* ============================= */
/* Helper Functions */
/* ============================= */

function formatOcrHtml(text) {
  if (!text) return "";

  const safeText = text.replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const withBreaks = safeText.replace(/\n/g, "<br/>");

  return `
<div style="
  font-family: monospace;
  line-height: 1.6;
  font-size: 14px;
  white-space: normal;
">
========== OCR TEXT ==========<br/>
${withBreaks}
</div>
`;
}

function extractItems(text) {
  const lines = text.split("\n");
  const items = [];

  for (let raw of lines) {
    let line = raw.trim();
    if (!line) continue;

    const lower = line.toLowerCase();

    if (
      lower.includes("total") ||
      lower.includes("subtotal") ||
      lower.includes("purse") ||
      lower.includes("vat") ||
      lower.includes("tid") ||
      lower.includes("trace") ||
      lower.includes("value card")
    ) {
      continue;
    }

    const priceMatch = line.match(/(\d{1,4}\.\d{2})\s*$/);
    if (!priceMatch) continue;

    const price = Number(priceMatch[1]);
    if (price <= 0 || price > 2000) continue;

    line = line.replace(/(\d{1,4}\.\d{2})\s*$/, "").trim();

    const qtyMatch = line.match(/\b([1-9])\b/);
    if (!qtyMatch) continue;

    const qty = Number(qtyMatch[1]);
    if (qty <= 0 || qty > 10) continue;

    line = line.replace(/\b([1-9])\b/, "").trim();
    line = line.replace(/@\d+\.\d{2}/, "").trim();
    line = line.replace(/[|£%"]/g, "").trim();

    if (line.length < 3) continue;

    items.push({
      name: line,
      qty,
      price,
    });
  }

  return items;
}

function extractSubTotal(text) {
  const match = text.match(/Sub\s*Total\s*([\d,]+\.\d{2})/i);
  return match ? Number(match[1].replace(/,/g, "")) : 0;
}

function extractTotal(text) {
  const lines = text.split("\n");

  for (let line of lines) {
    if (line.toLowerCase().includes("total")) {
      const match = line.match(/([\d,]+\.\d{2})/);
      if (match) {
        return Number(match[1].replace(/,/g, ""));
      }
    }
  }

  const numbers = text.match(/[\d,]+\.\d{2}/g);
  if (numbers && numbers.length > 0) {
    return Number(numbers[numbers.length - 1].replace(/,/g, ""));
  }

  return 0;
}

function extractDate(text) {
  const match = text.match(/\d{2}\/\d{2}\/\d{2,4}/);
  return match ? match[0] : null;
}

function extractReceiptNo(text) {
  const match = text.match(/R#\d+/i);
  return match ? match[0] : null;
}

/* ============================= */
/* OCR API */
/* ============================= */
app.post("/api/receipt", upload.single("image"), async (req, res) => {
  try {
    const { userId } = req.body;

    if (!req.file) {
      return res.status(400).json({ error: "No image uploaded" });
    }

    const fileName = `${uuid()}.png`;
    const uploadPath = path.join(uploadDir, fileName);

    await sharp(req.file.buffer)
      .rotate()
      .resize({ width: 1200 })
      .grayscale()
      .normalise()
      .sharpen()
      .median(1)
      .toFile(uploadPath);

    const result = await Tesseract.recognize(uploadPath, "tha+eng", {
      tessedit_pageseg_mode: 6,
      preserve_interword_spaces: 1,
      logger: (m) => console.log(m.status, m.progress),
    });

    const rawText = result.data.text;
    const confidence = result.data.confidence / 100;

    console.log("========== OCR TEXT ==========");
    console.log(rawText);
    console.log("Confidence:", confidence);
    console.log("================================");

    const ocrHtml = formatOcrHtml(rawText);

    const items = extractItems(rawText);
    const subTotal = extractSubTotal(rawText);
    const total = extractTotal(rawText);
    const date = extractDate(rawText);
    const receiptNo = extractReceiptNo(rawText);

    const receipt = await Receipt.create({
      userId,
      imageUrl: `/uploads/${fileName}`,
      rawText,
      ocrHtml, // ✅ เพิ่มใหม่
      items,
      subTotal,
      total,
      date,
      receiptNo,
      confidence,
    });

    res.json(receipt);
  } catch (err) {
    console.error("OCR ERROR:", err);
    res.status(500).json({ error: "OCR Failed" });
  }
});

/* ============================= */
app.get("/api/test", (req, res) => {
  res.json({ message: "Node server working" });
});

app.listen(process.env.PORT || 5000, () =>
  console.log(`Server running on port ${process.env.PORT || 5000}`),
);
