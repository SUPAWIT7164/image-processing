# 📋 AI Person Detection Settings

รายการ settings ทั้งหมดที่ใช้ในการ detect คนในระบบ Image Processing

---

## 🎯 Core Detection Settings

### 1. **Multi-Scale Resolutions** (`scales`)
**ตำแหน่ง:** `backend/ai/imageProcessor.js` → `CONFIG.scales`

**ค่าปัจจุบัน:**
```javascript
scales: [1920, 1280, 800, 480]
```

**คำอธิบาย:**
- ระบบจะ scan ภาพที่ **4 ระดับ resolution** เพื่อจับคนทุกขนาด
- **1920px** — จับคนตัวเล็ก/อยู่ไกลได้ดี (high detail)
- **1280px** — balance ระหว่างความเร็วและความแม่นยำ
- **800px** — จับคนตัวกลางได้ดี
- **480px** — จับคนตัวใหญ่/ใกล้กล้องได้ชัด

**ผลกระทบ:**
- ยิ่งมี scale มาก → detect ได้แม่นยำขึ้น แต่ช้าลง
- แนะนำ: ใช้ 3–4 scales สำหรับกล้อง CCTV มุมกว้าง

---

### 2. **Detection Threshold** (`minScore`)
**ตำแหน่ง:** `backend/ai/imageProcessor.js` → `CONFIG.minScore`

**ค่าปัจจุบัน:**
```javascript
minScore: 0.05  // = 5% confidence
```

**คำอธิบาย:**
- **Threshold ต่ำสุด** ที่ COCO-SSD จะ report detection
- ค่าต่ำ = จับคนที่ถูกบังบางส่วน/อยู่ไกล/confidence ต่ำได้
- ค่าสูง = จับเฉพาะคนที่ชัดเจนมาก

**ผลกระทบ:**
- `0.05` = จับคนได้มาก (อาจมี false positive)
- `0.10` = สมดุล
- `0.20` = จับเฉพาะคนที่ชัดเจนมาก (อาจ miss คนที่ถูกบัง)

---

### 3. **Max Detections Per Scale** (`maxDetections`)
**ตำแหน่ง:** `backend/ai/imageProcessor.js` → `CONFIG.maxDetections`

**ค่าปัจจุบัน:**
```javascript
maxDetections: 100
```

**คำอธิบาย:**
- จำนวน **object สูงสุด** ที่ COCO-SSD จะ detect ต่อ 1 scale
- รวมทุก class (person, chair, laptop, etc.)

**ผลกระทบ:**
- ค่าต่ำ = อาจถูก cap → miss คน (ถ้ามี object อื่นเยอะ)
- ค่าสูง = ไม่ถูก cap → detect ได้ครบ แต่ช้าลง
- **100** = เหมาะกับภาพ office ที่มี object เยอะ

---

### 4. **NMS IoU Threshold** (`nmsIouThreshold`)
**ตำแหน่ง:** `backend/ai/imageProcessor.js` → `CONFIG.nmsIouThreshold`

**ค่าปัจจุบัน:**
```javascript
nmsIouThreshold: 0.45  // = 45% overlap
```

**คำอธิบาย:**
- **Non-Maximum Suppression (NMS)** — รวม detections จากหลาย scale
- ถ้า 2 bounding boxes **ทับกันเกิน 45%** → ถือว่าเป็นคนเดียวกัน → merge
- ค่าสูง = merge น้อย (เก็บคนที่นั่งใกล้กันแยกกัน)
- ค่าต่ำ = merge มาก (อาจรวมคน 2 คนเป็น 1)

**ผลกระทบ:**
- `0.30` = merge เยอะ → อาจนับคน 2 คนเป็น 1 คน
- `0.45` = สมดุล (ปัจจุบัน)
- `0.60` = merge น้อย → อาจนับคน 1 คนเป็น 2 คน

---

### 5. **Minimum Final Score** (`minFinalScore`)
**ตำแหน่ง:** `backend/ai/imageProcessor.js` → `CONFIG.minFinalScore`

**ค่าปัจจุบัน:**
```javascript
minFinalScore: 0.07  // = 7% confidence
```

**คำอธิบาย:**
- **กรองผลลัพธ์สุดท้าย** — ตัด detections ที่ confidence ต่ำเกินไป
- ใช้หลังจาก NMS แล้ว

**ผลกระทบ:**
- `0.05` = เก็บทุกคน (อาจมี false positive)
- `0.07` = สมดุล (ปัจจุบัน) — sweet spot สำหรับกล้อง CCTV
- `0.12` = ตัดคนที่ confidence ต่ำ → อาจ miss คนจริง

**⚠️ สำคัญ:** ค่านี้เคยเป็น `0.12` → ตัดคนจาก 13→8 คน ดังนั้นลดเป็น `0.07`

---

## 🎨 Annotation Settings (วงกลมรอบหัว)

**ตำแหน่ง:** `backend/ai/imageProcessor.js` → `drawAnnotations()` → `options`

**ค่าปัจจุบัน:**
```javascript
{
    circleColor: '#00FF00',        // สีเขียว neon
    circleStroke: 3,               // ความหนาเส้นวงกลม (3px)
    bboxColor: '#FF6600',          // สีส้มสำหรับ bounding box
    bboxStroke: 2,                // ความหนาเส้น bbox (2px)
    labelBg: 'rgba(0,0,0,0.7)',   // พื้นหลัง label (ดำโปร่งแสง)
    labelColor: '#FFFFFF',          // สีตัวอักษร label (ขาว)
    showLabel: true,               // แสดงเลข + confidence
    showBbox: true,               // แสดง bounding box
    showHeadCircle: true,         // แสดงวงกลมรอบหัว
}
```

**คำอธิบาย:**
- **Head Position:** หัวอยู่ที่ **12% จากด้านบน** ของ bounding box
- **Circle Radius:** **30% ของ bbox width** (ปรับตามขนาดคน)
- **Label Format:** `#1 85%` (เลขลำดับ + confidence %)

---

## 🤖 AI Model Settings

### Model: **COCO-SSD (MobileNet v2)**
**ตำแหน่ง:** `backend/ai/imageProcessor.js` → `getCocoSsdModel()`

**ค่าปัจจุบัน:**
```javascript
const cocoSsd = require('@tensorflow-models/coco-ssd');
_cocoModel = await cocoSsd.load({ base: 'mobilenet_v2' });
```

**คำอธิบาย:**
- **COCO-SSD** = Object Detection model ที่ detect 80 classes (รวม "person")
- **MobileNet v2** = lightweight backbone (เร็ว แต่แม่นยำน้อยกว่า ResNet)
- **Backend:** TensorFlow.js **WASM** (ไม่ต้อง compile native)

**ผลกระทบ:**
- MobileNet v2 = เร็ว (~3–12 วินาที) แต่แม่นยำน้อยกว่า
- ResNet = ช้ากว่า แต่แม่นยำกว่า (ไม่แนะนำสำหรับ real-time)

---

## 📊 Processing Pipeline

### ขั้นตอนการประมวลผล:

1. **Load Image** → อ่าน JPG จาก disk
2. **Multi-Scale Detection** → scan 4 resolutions (1920, 1280, 800, 480px)
3. **Filter "person"** → กรองเฉพาะ class "person"
4. **NMS** → รวม duplicates จากต่าง scale (IoU > 45%)
5. **Final Filter** → ตัด detections ที่ confidence < 7%
6. **Draw Annotations** → วาดวงกลม + label (ถ้าเปิดใช้งาน)
7. **Save Results** → บันทึก JSON + ภาพ annotated

---

## 🔧 วิธีปรับ Settings

### 1. **ปรับใน Code:**
แก้ไข `backend/ai/imageProcessor.js` → `CONFIG` object

### 2. **ตัวอย่างการปรับ:**

**เพิ่มความแม่นยำ (ช้าลง):**
```javascript
scales: [2560, 1920, 1280, 800],  // เพิ่ม scale สูงสุด
minScore: 0.03,                    // ต่ำลง → จับคนได้มากขึ้น
maxDetections: 150,                // เพิ่ม cap
```

**เพิ่มความเร็ว (แม่นยำน้อยลง):**
```javascript
scales: [1280, 800],                // ลด scale → เร็วขึ้น
minScore: 0.10,                    // สูงขึ้น → filter เร็วขึ้น
maxDetections: 50,                 // ลด cap
```

**ลด False Positive:**
```javascript
minFinalScore: 0.12,               // สูงขึ้น → ตัด noise
nmsIouThreshold: 0.50,             // สูงขึ้น → merge น้อยลง
```

**เพิ่ม Recall (จับคนได้มากขึ้น):**
```javascript
minScore: 0.03,                    // ต่ำลง
minFinalScore: 0.05,               // ต่ำลง
nmsIouThreshold: 0.40,             // ต่ำลง → merge มากขึ้น
```

---

## 📈 Performance Metrics

**ค่าปัจจุบัน (ภาพ office 2560x1440):**
- **Processing Time:** ~4–12 วินาที (ขึ้นกับจำนวนคน)
- **Accuracy:** ~13/13 คน (100%) สำหรับภาพที่ทดสอบ
- **False Positive Rate:** ต่ำ (มีบ้างจาก confidence ต่ำ)
- **False Negative Rate:** ต่ำ (จับคนที่ถูกบังบางส่วนได้)

---

## ⚠️ ข้อควรระวัง

1. **`minFinalScore`** — อย่าตั้งสูงเกินไป (เคยเป็น 0.12 → ตัดคนจริงออก)
2. **`nmsIouThreshold`** — อย่าตั้งต่ำเกินไป (อาจ merge คน 2 คนเป็น 1)
3. **`scales`** — ยิ่งมาก → ช้าลง แต่แม่นยำขึ้น
4. **`maxDetections`** — อย่าตั้งต่ำเกินไป (อาจถูก cap จาก object อื่น)

---

## 📝 Summary Table

| Setting | ค่าปัจจุบัน | หน้าที่ | ผลกระทบถ้าปรับ |
|---------|------------|--------|----------------|
| `scales` | `[1920, 1280, 800, 480]` | Multi-scale resolutions | มาก = แม่นยำ↑ ช้า↓ |
| `minScore` | `0.05` | Detection threshold | ต่ำ = จับได้มาก↑ false+↑ |
| `maxDetections` | `100` | Max objects per scale | สูง = ไม่ถูก cap |
| `nmsIouThreshold` | `0.45` | NMS overlap threshold | สูง = merge น้อย |
| `minFinalScore` | `0.07` | Final confidence filter | สูง = ตัด noise↑ miss↑ |

---

**อัพเดทล่าสุด:** 2026-02-16  
**ไฟล์:** `backend/ai/imageProcessor.js`





