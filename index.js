const express = require("express")
const rateLimit = require("express-rate-limit")
const crypto = require("crypto")
const fs = require("fs")
const app = express()

app.use(express.json())

// ==============================
// CONFIG — ตั้งค่าจาก Environment Variables
// ==============================
const ADMIN_SECRET = process.env.ADMIN_SECRET
const SCRIPT_CONTENT = process.env.SCRIPT_CONTENT
const PORT = process.env.PORT || 3000

// ตรวจสอบ env ที่จำเป็น ถ้าไม่มีให้หยุดทันที
if (!ADMIN_SECRET) {
  console.error("❌ ERROR: ADMIN_SECRET environment variable is required")
  process.exit(1)
}
if (!SCRIPT_CONTENT) {
  console.error("❌ ERROR: SCRIPT_CONTENT environment variable is required")
  process.exit(1)
}

// ==============================
// DATABASE (keys.json)
// ==============================
const KEYS_FILE = "./keys.json"

function loadKeys() {
  if (!fs.existsSync(KEYS_FILE)) {
    fs.writeFileSync(KEYS_FILE, JSON.stringify({}))
  }
  try {
    return JSON.parse(fs.readFileSync(KEYS_FILE, "utf8"))
  } catch {
    return {}
  }
}

function saveKeys(keys) {
  fs.writeFileSync(KEYS_FILE, JSON.stringify(keys, null, 2))
}

// ==============================
// RATE LIMITING
// ==============================
const publicLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 นาที
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: "rate_limited" }
})

const adminLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 นาที
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: "rate_limited" }
})

app.use("/check", publicLimiter)
app.use("/script", publicLimiter)
app.use("/admin", adminLimiter)

// ==============================
// ENCRYPT SCRIPT — AES-256-GCM (ปลอดภัยกว่า CBC)
// ==============================
function encryptScript(text, keyStr) {
  // ใช้ SHA-256 เพื่อทำให้ key มีขนาด 32 bytes เสมอ
  const keyBuffer = crypto.createHash("sha256").update(keyStr).digest()
  const iv = crypto.randomBytes(12) // GCM ใช้ 12 bytes
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuffer, iv)

  let encrypted = cipher.update(text, "utf8", "hex")
  encrypted += cipher.final("hex")
  const authTag = cipher.getAuthTag().toString("hex")

  // format: iv:authTag:encryptedData
  return iv.toString("hex") + ":" + authTag + ":" + encrypted
}

// ==============================
// VALIDATE INPUT
// ==============================
function isValidKey(key) {
  return typeof key === "string" && /^KEY-[A-F0-9]{8}-[A-F0-9]{8}$/.test(key)
}

function isValidHwid(hwid) {
  return typeof hwid === "string" && hwid.length >= 1 && hwid.length <= 64 && /^[a-zA-Z0-9_-]+$/.test(hwid)
}

// ==============================
// CHECK KEY API
// ==============================
app.get("/check", (req, res) => {
  const { key, hwid } = req.query

  if (!key || !hwid) {
    return res.status(400).json({ status: "missing_params" })
  }

  // Validate format ก่อน
  if (!isValidKey(key)) {
    return res.json({ status: "invalid" })
  }
  if (!isValidHwid(hwid)) {
    return res.status(400).json({ status: "invalid_hwid" })
  }

  const keys = loadKeys()

  if (!keys[key]) {
    return res.json({ status: "invalid" })
  }

  const keyData = keys[key]

  // เช็คหมดอายุ
  if (keyData.expiry && new Date() > new Date(keyData.expiry)) {
    return res.json({ status: "expired" })
  }

  // เช็ค HWID
  if (!keyData.hwid) {
    // ครั้งแรกที่ใช้ → บันทึก HWID
    keys[key].hwid = hwid
    saveKeys(keys)
  } else if (keyData.hwid !== hwid) {
    return res.json({ status: "hwid_mismatch" })
  }

  // อัพเดทเวลาใช้ล่าสุด
  keys[key].lastUsed = new Date().toISOString()
  saveKeys(keys)

  return res.json({ status: "valid" })
})

// ==============================
// GET SCRIPT API
// ==============================
app.get("/script", (req, res) => {
  const { key, hwid } = req.query

  if (!key || !hwid) {
    return res.status(400).json({ status: "missing_params" })
  }

  if (!isValidKey(key)) {
    return res.status(403).send("-- invalid")
  }
  if (!isValidHwid(hwid)) {
    return res.status(400).send("-- invalid_hwid")
  }

  const keys = loadKeys()

  if (!keys[key]) {
    // หน่วงเวลาเล็กน้อย ป้องกัน timing attack
    setTimeout(() => res.status(403).send("-- invalid"), 100)
    return
  }

  const keyData = keys[key]

  if (keyData.expiry && new Date() > new Date(keyData.expiry)) {
    return res.status(403).send("-- expired")
  }

  if (!keyData.hwid || keyData.hwid !== hwid) {
    return res.status(403).send("-- hwid_mismatch")
  }

  // Encrypt ก่อนส่ง
  const encrypted = encryptScript(SCRIPT_CONTENT, key)
  res.send(encrypted)
})

// ==============================
// ADMIN: ตรวจสอบ Secret
// ==============================
function checkAdminSecret(secret) {
  if (!secret || typeof secret !== "string") return false
  // ใช้ timingSafeEqual ป้องกัน timing attack
  try {
    return crypto.timingSafeEqual(
      Buffer.from(secret),
      Buffer.from(ADMIN_SECRET)
    )
  } catch {
    return false
  }
}

// ==============================
// ADMIN: สร้าง KEY ใหม่
// ==============================
app.post("/admin/create-key", (req, res) => {
  const { adminSecret, days } = req.body

  if (!checkAdminSecret(adminSecret)) {
    return res.status(403).json({ status: "forbidden" })
  }

  // Validate days
  if (days !== undefined && days !== null) {
    const daysNum = Number(days)
    if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 3650) {
      return res.status(400).json({ status: "invalid_days" })
    }
  }

  const newKey = "KEY-" + crypto.randomBytes(4).toString("hex").toUpperCase() +
                 "-" + crypto.randomBytes(4).toString("hex").toUpperCase()

  const expiry = days
    ? new Date(Date.now() + Number(days) * 24 * 60 * 60 * 1000).toISOString()
    : null

  const keys = loadKeys()
  keys[newKey] = {
    hwid: null,
    expiry: expiry,
    createdAt: new Date().toISOString(),
    lastUsed: null
  }
  saveKeys(keys)

  res.json({ status: "created", key: newKey, expiry })
})

// ==============================
// ADMIN: ดู KEY ทั้งหมด
// ==============================
app.get("/admin/keys", (req, res) => {
  const { adminSecret } = req.query

  if (!checkAdminSecret(adminSecret)) {
    return res.status(403).json({ status: "forbidden" })
  }

  const keys = loadKeys()
  res.json(keys)
})

// ==============================
// ADMIN: รีเซ็ต HWID
// ==============================
app.post("/admin/reset-hwid", (req, res) => {
  const { adminSecret, key } = req.body

  if (!checkAdminSecret(adminSecret)) {
    return res.status(403).json({ status: "forbidden" })
  }

  if (!isValidKey(key)) {
    return res.status(400).json({ status: "invalid_key_format" })
  }

  const keys = loadKeys()
  if (!keys[key]) return res.status(404).json({ status: "key_not_found" })

  keys[key].hwid = null
  saveKeys(keys)

  res.json({ status: "hwid_reset", key })
})

// ==============================
// ADMIN: ลบ KEY
// ==============================
app.post("/admin/delete-key", (req, res) => {
  const { adminSecret, key } = req.body

  if (!checkAdminSecret(adminSecret)) {
    return res.status(403).json({ status: "forbidden" })
  }

  if (!isValidKey(key)) {
    return res.status(400).json({ status: "invalid_key_format" })
  }

  const keys = loadKeys()
  if (!keys[key]) return res.status(404).json({ status: "key_not_found" })

  delete keys[key]
  saveKeys(keys)

  res.json({ status: "deleted", key })
})

// ==============================
// 404 Fallback
// ==============================
app.use((req, res) => {
  res.status(404).json({ status: "not_found" })
})

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`)
})
