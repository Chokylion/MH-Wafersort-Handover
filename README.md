# MH Wafer Sort — Withdrawal List (Handover)

ส่งต่องานโปรเจค MH Wafer Sort (CSP) ให้ทีม: ไอเดีย, rule, ไฟล์, และสิ่งที่ต้องทำต่อ
*Handover of the MH Wafer Sort withdrawal-list tool: idea, rule, files, next steps.*

> ⚠️ มีชื่อ lot / tester จริงของ ADI → repo นี้ต้องเป็น **private**

---

## 1. สรุป 30 วินาที

| | |
|---|---|
| **ปัญหา** | MH ใช้ 90+ นาที/รอบ ไล่ดู EWB 80+ tester เพื่อเลือก lot ที่จะเบิก ใช้กฎ "+6" ที่จำเอา |
| **ทางแก้** | ปุ่ม **GENERATE** อ่าน EWB → รวมชั่วโมงงานที่เหลือของแต่ละ tester → รายการเบิก 24 ชม. แบ่ง 4 ช่วง ช่วงละ 6 ชม. ช่วงแรก = **MUST (สีแดง)** |
| **ผล back-test** (16 วัน, 1,567 checks, 88 lots) | tester ที่งานหมดช่วง 07–13: **795/795** อยู่ใน MUST · ความแม่นแต่ละช่วง **100 / 95 / 70 / 64%** |
| **ประโยชน์** | MH ได้เวลาคืน 90 นาที/รอบ = 180 นาที/วัน · ทีมเดิมรองรับ tester เพิ่ม ~16 เครื่อง (~$2,800–9,200/ปี, estimate) |
| **สถานะ** | MH + operator OK ทั้ง design/function · Sup. Tang (MH supervisor) approve · P'Ouan เห็นด้วยให้เสนอ IT · ตอนนี้เป็น **demo mode** (ยังไม่ต่อ EWB ตรง) |

---

## 2. ไอเดียหลัก — ต้องการเลขเดียว

> **ทั้งระบบใช้แค่ "ชั่วโมงงานที่เหลือของแต่ละ tester"**
> ถึง EWB จะเปลี่ยนเว็บ/ระบบ ไม่ต้องรื้อ: ขอแค่หาเลข **remaining time ของ lot หรือ tester** ได้ → ใส่ rule เดิมได้เลย = จบ
>
> *The tool needs one number: hours of work left on each tester. If EWB changes, find the remaining time per lot/tester and feed the same rule.*

ชั่วโมงที่เหลือของ tester = รวม **REM HRS @UTIL** ของ
1. lot ที่กำลังรัน (SRT/SORT ที่ยังมี wafer เหลือ)
2. lot ที่อยู่ที่ tester แล้วแต่ยังไม่เริ่ม (SRT/SORT)
3. lot ที่เบิกแล้ว รออยู่ (KANBAN/STAGING)

- ถ้าไม่มี REM: ใช้ **wafer ที่เหลือ × HPW@UTIL** เช่น 6 × 0.96 = 5.8 ชม.
- ใช้เลข **@UTIL** (util จริง) ไม่ใช่ @100% — เลข @100% น้อยกว่าเวลาจริง
- lot ที่ยังอยู่บน die bank shelf **ไม่นับ** (ยังไม่มีใครเบิก)

---

## 3. Rule

**3.1 ล็อครอบตามเวลากด** (กดก่อนรอบ ≤ 1 ชม. นับเป็นรอบนั้น)

| เวลาอ่านข้อมูล | รอบ | MUST = งานหมดก่อน |
|---|---|---|
| 06:01–11:59 | 07:00 | 15:00 |
| 12:01–17:59 | 13:00 | 21:00 |
| 18:01–23:59 | 19:00 | 03:00 |
| 00:01–05:59 | 01:00 | 09:00 |

เช่น กด 07:22 → นับจาก 07:00 · กด 14:32 → นับจาก 13:00

**3.2 คำนวณ** `h = ชม.ที่ผ่านไปจากต้นรอบ + ชม.งานที่เหลือของ tester` (= เวลาที่ lot ถัดไปต้องถึง tester)

**3.3 แบ่งช่วง** (ตัวอย่างรอบ 07:00; รอบอื่นเลื่อนตาม)

| h (ชม.) | ช่วง | ความหมาย |
|---|---|---|
| < 8 | 07–13 **MUST (แดง)** | 6 ชม. + die bank lead time 2 ชม. → ต้องเบิกรอบนี้ |
| 8 – < 12 | 13–19 | เบิกล่วงหน้าได้ |
| 12 – < 18 | 19–01 | เบิกล่วงหน้าได้ |
| 18 – 24 | 01–07 | เบิกล่วงหน้าได้ |
| > 24 | ไม่อยู่ใน list | ยังไม่ต้องเบิก |

**3.4 อื่นๆ**
- lot ถัดไป = lot แรก **ใต้** แถวที่กำลังรันที่ยังไม่เบิก; ถ้าไม่มี → lot แรก **เหนือ** แถวนั้นที่ยังอยู่ใน die bank
- 1 tester ได้ lot ใหม่สูงสุด 1 lot ต่อการกด · เรียงตามเวลาที่ต้องใช้ ก่อนสุดขึ้นก่อน
- **เทา** = tester ที่ไม่มีเลข REM → MH เช็คเอง
- Scope: tester **Active** ชื่อขึ้นต้น DOT, EAGLE, LTX, MICROFLEX, TERUFLEX, UFLEX · ข้าม lot ที่ HOLD, RETURN TO DB, lot ที่เทสครบแล้ว

---

## 4. Data contract (ถ้าเปลี่ยนแหล่งข้อมูล)

**5 fields ที่อ่านจาก EWB**

| Field | ตัวอย่าง | ใช้ทำอะไร |
|---|---|---|
| TESTER STATUS | `Active @ 78%` | เอาเฉพาะ Active |
| LOT | `VCJT6A3B9A` | ชื่อ lot ใน list |
| WAFERS | `25.0 / 6.0` | ทั้งหมด / ที่ยังไม่เทส (> 0 = กำลังรัน) |
| REM HRS | `4.3 / 5.8` | @100% / **@UTIL** ← ใช้เลขที่ 2 |
| LOCATION | `SRT` `KANBAN` `D1-01-02_S10` | ที่ tester / เบิกแล้ว / ยังอยู่ die bank |

**JSON ที่ `rule.js` อ่าน** (`EWBRule.decide(snapshot, opts)`) — แหล่งใหม่แค่ส่ง format นี้มา:

```text
snapshot = { stamp: "YYYY-MM-DDTHH:MM",          // เวลาที่อ่านข้อมูล
  testers: [ { tester, status,                    // "Active", ...
    lots: [ { lot, location, comments,            // comments: HOLD / head #A #B
              total, actRem, remUtil } ] } ] }     // wafers ทั้งหมด, wafers เหลือ, ชม.เหลือ @UTIL
```
lots เรียงจากบนลงล่างตามหน้า EWB

---

## 5. วิธีรัน (demo)

1. เปิด `ewb-history/ewb-list-24h.html` ด้วย Edge/Chrome (ไม่ต้องติดตั้งอะไร)
2. ช่อง **DEMO ONLY** เลือก 1 ใน 5 เช้า → กด **GENERATE**
3. ต่อท้าย URL ด้วย `?anon=1` = ซ่อนชื่อ tester/lot

```powershell
cd ewb-history
node --test rule.test.js          # unit tests 23 cases → 23/23 pass (Node v24)
node import.js <ewb-copy.txt>     # text ที่ copy จากหน้า EWB → <date>T<time>.json (--at ตั้งเวลาเอง)
```

---

## 6. สิ่งที่ต้องทำต่อ (To-do)

| # | งาน | รายละเอียด | ใคร |
|---|---|---|---|
| 1 | **ต่อ EWB ตรงกับ IT** | ตอนนี้ต้อง copy ข้อมูลก่อนกด → ใส่ logic `rule.js` ในเว็บ EWB หรือให้ EWB ส่ง remaining time ต่อ lot/tester (ข้อ 4) | IT + P'Ouan |
| 2 | **แก้ bug กดตรงชั่วโมง** (ก่อนส่ง IT) | อ่านข้อมูล 06:00 / 12:00 / 18:00 / 00:00 พอดี → ไม่มี MUST · `ewb-list-24h.html` บรรทัด 120 `sinceDay0`: `d > 24 - EARLY_H` → `d >= 24 - EARLY_H` | dev |
| 3 | **Control plan ทุกสัปดาห์** | **WIP**: เวลาเริ่มบน tester − เวลาพร้อม (list + die bank) ต้องไม่มากกว่าเดิม (ref 7.7 ชม./lot) → มากกว่าเดิม: หาสาเหตุ · **EWB accuracy**: tester ที่งานหมด 07–13 ต้องอยู่ในแดง 100% (list ที่ save vs tester log) → ต่ำกว่า: ACT NOW | MH shift lead |
| 4 | **ACT NOW** | tester ยังรอ lot → MH เบิกมือทันที + หาสาเหตุวันเดียวกัน | MH |
| 5 | **วัด die bank lead time ทุกรอบ** | ถ้าปล่อย lot ได้ ≤ 2 ชม. สม่ำเสมอ → ลอง 4 รอบ/วัน เบิกเฉพาะ MUST (ตัวอย่าง 8 lots: WIP 61.6 → 21.5 lot-hours) | MH + die bank |
| 6 | **เช็ค HPW ของ MAX20348** | EWB ให้ชั่วโมงมากกว่าจริง (54 จาก 91 ความต่างหลัง 13:00) → คุยกับเจ้าของ EWB | EWB owner |
| 7 | **Approve standard work + control plan** | P'Ouan approve → MH shift lead rollout ทุกกะ | P'Ouan, shift lead |
| 8 | Element time study งาน MH | ทำ standard time / standard manpower | IE |
| 9 | ใช้กับ line อื่น | ต้อง back-test ใหม่ก่อน (ตอนนี้ CSP, ส่วนใหญ่ DOT 1,274 checks) | IE |

**ข้อจำกัด:** ช่วง 19–01 / 01–07 แม่นน้อยกว่า (70% / 64%) → ยิ่งไกลยิ่งเดายาก → **กดบ่อย = ได้ข้อมูลสดทุกครั้ง** (รอบ 19:00 กดใหม่)

---

## 7. ไฟล์

```text
docs/MH-Wafersort-Final-DMAIC-v3.pdf   สไลด์สรุปโปรเจค (42 หน้า)
ewb-history/
  ewb-list-24h.html   หน้าเว็บ MH: GENERATE, 4 การ์ด, board สี
  rule.js             logic: หา lot ที่รัน, รวมชั่วโมง, หา lot ถัดไป
  change-pairs.js     ข้อมูล EWB 5 วัน (demo)
  import.js           แปลง text ที่ copy จาก EWB → JSON
  rule.test.js        unit tests 23 cases (+ 4 × .json snapshot)
```

เล่มรายงาน TH/EN + Excel evidence: repo `Chokylion/Chula-Final-Project-ADI` (private)

## 8. ติดต่อ

| ใคร | บทบาท |
|---|---|
| Kittayod Watamathurot | ผู้ทำโปรเจค (IE co-op) |
| P'Ouan Soravorn Pochpring | company mentor — นำเสนอ IT |
| Sup. Tang | MH supervisor — approve หน้าเว็บ |
| MH shift lead | rollout ทุกกะ |
