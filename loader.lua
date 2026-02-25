-- ============================================================
--  LOADER.LUA — วางบน GitHub ได้ (ไม่มีโค้ดจริง)
-- ============================================================

local SERVER_URL = "https://my-key-server-ncpm.onrender.com" -- ← เปลี่ยนตรงนี้

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local player = Players.LocalPlayer

-- ============================================================
-- ฟังก์ชัน Decrypt AES-256-GCM
-- format ที่เซิร์ฟเวอร์ส่งมา: iv:authTag:encryptedData
-- ============================================================
local function decryptScript(encrypted, key)
    -- แยก iv, authTag, data
    local iv, authTag, data = encrypted:match("^([^:]+):([^:]+):(.+)$")
    if not iv or not authTag or not data then
        return nil, "invalid_format"
    end

    -- ลอง decrypt ด้วย executor ที่รองรับ AES-GCM
    local ok, result = pcall(function()
        -- Synapse X / Seliodre
        if syn and syn.crypt then
            return syn.crypt.decrypt(data, key, iv, "AES-GCM", authTag)
        end
        -- KRNL / Fluxus
        if crypt and crypt.decrypt then
            return crypt.decrypt(data, key, iv, "AES-GCM", authTag)
        end
        -- Solara / Wave
        if (not syn) and (not crypt) then
            return nil
        end
    end)

    if ok and result then
        return result, nil
    end

    return nil, "decrypt_failed"
end

-- ============================================================
-- HWID — ใช้ UserId (ปรับเพิ่มได้ถ้าต้องการ)
-- ============================================================
local function getHWID()
    return tostring(player.UserId)
end

-- ============================================================
-- UI
-- ============================================================
local ScreenGui = Instance.new("ScreenGui")
local Frame = Instance.new("Frame")
local Title = Instance.new("TextLabel")
local KeyBox = Instance.new("TextBox")
local SubmitBtn = Instance.new("TextButton")
local StatusLabel = Instance.new("TextLabel")

ScreenGui.Name = "KeySystem"
ScreenGui.ResetOnSpawn = false
ScreenGui.Parent = game:GetService("CoreGui")

Frame.Size = UDim2.new(0, 400, 0, 220)
Frame.Position = UDim2.new(0.5, -200, 0.5, -110)
Frame.BackgroundColor3 = Color3.fromRGB(18, 18, 28)
Frame.BorderSizePixel = 0
Frame.Parent = ScreenGui
Instance.new("UICorner", Frame).CornerRadius = UDim.new(0, 12)

Title.Size = UDim2.new(1, 0, 0, 50)
Title.Position = UDim2.new(0, 0, 0, 10)
Title.BackgroundTransparency = 1
Title.Text = "🔑  Key System"
Title.TextColor3 = Color3.fromRGB(255, 255, 255)
Title.TextSize = 22
Title.Font = Enum.Font.GothamBold
Title.Parent = Frame

KeyBox.Size = UDim2.new(0.85, 0, 0, 45)
KeyBox.Position = UDim2.new(0.075, 0, 0, 70)
KeyBox.BackgroundColor3 = Color3.fromRGB(30, 30, 45)
KeyBox.BorderSizePixel = 0
KeyBox.PlaceholderText = "KEY-XXXX-XXXX"
KeyBox.PlaceholderColor3 = Color3.fromRGB(120, 120, 140)
KeyBox.TextColor3 = Color3.fromRGB(255, 255, 255)
KeyBox.TextSize = 16
KeyBox.Font = Enum.Font.Gotham
KeyBox.ClearTextOnFocus = false
KeyBox.Parent = Frame
Instance.new("UICorner", KeyBox).CornerRadius = UDim.new(0, 8)

SubmitBtn.Size = UDim2.new(0.85, 0, 0, 40)
SubmitBtn.Position = UDim2.new(0.075, 0, 0, 125)
SubmitBtn.BackgroundColor3 = Color3.fromRGB(88, 101, 242)
SubmitBtn.BorderSizePixel = 0
SubmitBtn.Text = "ยืนยัน Key"
SubmitBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
SubmitBtn.TextSize = 16
SubmitBtn.Font = Enum.Font.GothamBold
SubmitBtn.Parent = Frame
Instance.new("UICorner", SubmitBtn).CornerRadius = UDim.new(0, 8)

StatusLabel.Size = UDim2.new(1, 0, 0, 30)
StatusLabel.Position = UDim2.new(0, 0, 0, 175)
StatusLabel.BackgroundTransparency = 1
StatusLabel.Text = ""
StatusLabel.TextColor3 = Color3.fromRGB(200, 200, 200)
StatusLabel.TextSize = 14
StatusLabel.Font = Enum.Font.Gotham
StatusLabel.Parent = Frame

-- ============================================================
-- Logic
-- ============================================================
local function setStatus(text, color)
    StatusLabel.Text = text
    StatusLabel.TextColor3 = color or Color3.fromRGB(200, 200, 200)
end

local isProcessing = false

SubmitBtn.MouseButton1Click:Connect(function()
    if isProcessing then return end

    local key = KeyBox.Text:match("^%s*(.-)%s*$") -- trim whitespace
    local hwid = getHWID()

    if key == "" then
        setStatus("❌ กรุณากรอก Key", Color3.fromRGB(255, 80, 80))
        return
    end

    -- ตรวจ format ก่อน (KEY-XXXXXXXX-XXXXXXXX)
    if not key:match("^KEY%-[A-F0-9][A-F0-9][A-F0-9][A-F0-9][A-F0-9][A-F0-9][A-F0-9][A-F0-9]%-[A-F0-9][A-F0-9][A-F0-9][A-F0-9][A-F0-9][A-F0-9][A-F0-9][A-F0-9]$") then
        setStatus("❌ รูปแบบ Key ไม่ถูกต้อง", Color3.fromRGB(255, 80, 80))
        return
    end

    isProcessing = true
    SubmitBtn.Active = false
    setStatus("⏳ กำลังตรวจสอบ...")

    -- ตรวจสอบ Key
    local checkOk, checkResponse = pcall(function()
        return game:HttpGet(SERVER_URL .. "/check?key=" .. key .. "&hwid=" .. hwid)
    end)

    if not checkOk then
        setStatus("❌ ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์", Color3.fromRGB(255, 80, 80))
        isProcessing = false
        SubmitBtn.Active = true
        return
    end

    local parseOk, data = pcall(function()
        return HttpService:JSONDecode(checkResponse)
    end)

    if not parseOk or not data then
        setStatus("❌ ข้อมูลจากเซิร์ฟเวอร์ผิดพลาด", Color3.fromRGB(255, 80, 80))
        isProcessing = false
        SubmitBtn.Active = true
        return
    end

    if data.status == "valid" then
        setStatus("✅ Key ถูกต้อง! กำลังโหลด...", Color3.fromRGB(80, 255, 120))

        -- ดึง script (encrypted)
        local scriptOk, encryptedScript = pcall(function()
            return game:HttpGet(SERVER_URL .. "/script?key=" .. key .. "&hwid=" .. hwid)
        end)

        if not scriptOk or not encryptedScript or encryptedScript == "" then
            setStatus("❌ โหลด script ไม่สำเร็จ", Color3.fromRGB(255, 80, 80))
            isProcessing = false
            SubmitBtn.Active = true
            return
        end

        -- ถอดรหัส
        local decrypted, err = decryptScript(encryptedScript, key)

        if not decrypted then
            -- executor ไม่รองรับ AES-GCM — หยุดทำงาน (ไม่ fallback)
            setStatus("❌ Executor ไม่รองรับ (ใช้ Synapse/KRNL)", Color3.fromRGB(255, 80, 80))
            isProcessing = false
            SubmitBtn.Active = true
            return
        end

        task.wait(0.8)
        ScreenGui:Destroy()
        loadstring(decrypted)()

    elseif data.status == "expired" then
        setStatus("⏰ Key หมดอายุแล้ว", Color3.fromRGB(255, 165, 0))
    elseif data.status == "hwid_mismatch" then
        setStatus("🔒 Key นี้ถูกใช้กับบัญชีอื่นแล้ว", Color3.fromRGB(255, 80, 80))
    elseif data.status == "rate_limited" then
        setStatus("⏳ ลองอีกครั้งใน 1 นาที", Color3.fromRGB(255, 165, 0))
    else
        setStatus("❌ Key ไม่ถูกต้อง", Color3.fromRGB(255, 80, 80))
    end

    isProcessing = false
    SubmitBtn.Active = true
end)
