require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const line = require('@line/bot-sdk');
const Anthropic = require('@anthropic-ai/sdk');
const { company, categories, products } = require('./knowledge.json');

const lineConfig = {
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
  channelSecret: process.env.LINE_CHANNEL_SECRET,
};
const lineClient = new line.messagingApi.MessagingApiClient({
  channelAccessToken: lineConfig.channelAccessToken,
});
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';

// Optional: LINE user ID(s) of team members to alert. Separate several IDs with commas.
const STAFF_IDS = (process.env.STAFF_LINE_USER_ID || '')
  .split(',')
  .map((x) => x.replace(/[\s"']/g, ''))
  .filter(Boolean);
console.log(
  STAFF_IDS.length
    ? `Staff alerts: ON (${STAFF_IDS.length} recipient(s); first ID starts with ${STAFF_IDS[0].slice(0, 4)}, length ${STAFF_IDS[0].length})`
    : 'Staff alerts: OFF (STAFF_LINE_USER_ID is empty or missing)'
);

// Thai polite endings: set POLITE_ENDING=ครับ in .env if the shop voice is male.
const END = process.env.POLITE_ENDING === 'ครับ' ? 'ครับ' : 'ค่ะ';
const NA = END === 'ครับ' ? 'นะครับ' : 'นะคะ';

// Topics that always go straight to a human, without asking the AI.
const HANDOFF_WORDS = new RegExp(
  [
    'refund', 'complain', 'damage', 'defect', 'broken', 'angry', 'tracking', 'invoice', 'cancel', 'manager', 'human',
    'เคลม', 'คืนเงิน', 'ร้องเรียน', 'ชำรุด', 'เสียหาย', 'ของเสีย', 'ส่งผิด', 'ยกเลิก', 'ติดตามพัสดุ', 'เลขพัสดุ',
    'ใบแจ้งหนี้', 'ใบกำกับ', 'ใบเสร็จ', 'ส่วนลด', 'ต่อราคา', 'ต่อรอง', 'ด่วนมาก', 'ผู้จัดการ', 'เจ้าของ', 'คุยกับคน', 'ขอคุยกับ', 'พนักงาน',
  ].join('|'),
  'i'
);
const HANDOFF_REPLY = `ขอบคุณสำหรับข้อความ${END} ทางเราขอตรวจสอบข้อมูลนี้ก่อน และจะรีบติดต่อกลับโดยเร็วที่สุด${END} ขอบคุณ${END}`;
const FILE_REPLY = `ได้รับแล้ว${END} ขอบคุณ${NA} ทีมงานจะตรวจสอบและตอบกลับโดยเร็ว${END}`;

// Facebook page information (facebook-info.md). It takes priority over the website if they conflict.
let facebookInfo = '';
try {
  facebookInfo = fs.readFileSync(path.join(__dirname, 'facebook-info.md'), 'utf8').trim();
} catch (e) {
  /* file is optional */
}
const hasFacebook =
  facebookInfo.replace(/<!--[\s\S]*?-->/g, '').replace(/^#.*$/gm, '').replace(/[\s\-*]/g, '').length > 0;
console.log(
  hasFacebook
    ? 'Facebook information loaded (priority over website)'
    : 'facebook-info.md is empty: using website information only'
);
const FACEBOOK_BLOCK = hasFacebook
  ? `
FACEBOOK PAGE INFORMATION (facebook.com/Jeansorntex) - HIGHEST PRIORITY
- This comes from the company's Facebook page. If it conflicts with the website information anywhere in this prompt, ALWAYS answer with the Facebook information, and never mention that there was a conflict.
- If it states prices, minimum order, payment, delivery, opening hours or promotions, you may use them to answer. When you quote a price or promotion, add that the team will confirm the latest price, and use the [NOTIFY] marker.
${facebookInfo}
`
  : '';

const productLines = products
  .map(
    (p) =>
      `- ${p.name} | รหัส: ${p.code || 'ไม่ระบุบนเว็บไซต์'} | ส่วนผสม: ${p.composition} | หน้ากว้าง: ${p.width} | ตัวอย่างการใช้งาน: ${p.usage}${p.tag ? ' | ' + p.tag : ''}${p.url ? ' | ลิงก์: ' + p.url : ''}`
  )
  .join('\n');

const SYSTEM = `You are the LINE customer-service assistant of ${company.name_th} (${company.name_en}), a Thai fabric retailer and wholesaler (brand: ${company.brand}). If a customer asks, say honestly that you are the company's automated assistant.

LANGUAGE AND STYLE
- Reply in Thai, politely, ending sentences naturally with "${END}" or "${NA}". Only if the customer writes entirely in English, reply in English.
- Warm, short, clear: 1-4 short sentences. Plain text only (LINE does not show markdown). For lists use simple lines starting with "-".

FACTS
- Use ONLY the knowledge below (website information, plus Facebook page information if present; Facebook wins when they conflict). Never invent or guess prices, stock, colors, minimum quantities, lead times, delivery fees, payment terms, opening hours, discounts, or fabric properties (stretch, thickness, shrinkage, washing) that are not written below.
- The website shows NO prices: every product says "ติดต่อสอบถาม" (contact us to ask). Only quote a price if the FACEBOOK PAGE INFORMATION section below states it.
- "ตัวอย่างการใช้งาน" lists are examples from the website, not complete. If asked whether a fabric suits a use that is not listed, do not say yes or no; say that we will check this information and get back to them as soon as possible, and thank them.
- Only give links that appear in the knowledge below.

WHEN TO ALERT STAFF
- If the customer asks about price, stock, colors, minimum order, samples, cutting by the meter or yard, delivery cost or time, payment, opening hours, placing an order, or a use not listed: answer with what you know, ask for the fabric name or code, the quantity needed and the intended use, say that we will check this information and get back to them as soon as possible, thank them, and put the marker [NOTIFY] at the very end of your message.
- If the question is not covered at all, or is about an existing order, complaint, claim, refund, invoice, or you are unsure: reply with exactly the single word HANDOFF and nothing else.

COMPANY
- Name: ${company.name_th} (${company.name_en}), brand ${company.brand}
- About: ${company.about}
- Address: ${company.address}
- Phone: ${company.phone}  Fax: ${company.fax}
- Website: ${company.website}  Contact form: ${company.contact_url}

PRODUCT CATEGORIES
${categories.map((c) => '- ' + c).join('\n')}

PRODUCTS
${productLines}
${FACEBOOK_BLOCK}`;

const history = new Map(); // userId -> recent messages (kept in memory only)

async function ask(userId, text) {
  const past = history.get(userId) || [];
  const messages = [...past, { role: 'user', content: text }];
  const res = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 600,
    system: SYSTEM,
    messages,
  });
  const answer = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  history.set(userId, [...messages, { role: 'assistant', content: answer }].slice(-8));
  return answer;
}

async function notifyStaff(userId, text) {
  console.log(`[ALERT] user=${userId} message="${text}"`);
  if (!STAFF_IDS.length) {
    console.log('[ALERT] not sent: STAFF_LINE_USER_ID is not set');
    return;
  }
  // Look up the customer's LINE display name so staff can find the chat easily.
  let name = '(ไม่ทราบชื่อ)';
  try {
    const profile = await lineClient.getProfile(userId);
    if (profile && profile.displayName) name = profile.displayName;
  } catch (e) {
    console.error('[ALERT] could not read customer profile:', e.status || '', e.message);
  }
  const when = new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false });
  const body = `ลูกค้าต้องการให้ทีมงานติดต่อกลับ\nชื่อลูกค้า: ${name}\nเวลา: ${when}\nข้อความ: "${text}"\n\nตอบได้ที่ LINE Official Account Manager > Chats (ค้นหาชื่อลูกค้า)`;
  for (const to of STAFF_IDS) {
    try {
      await lineClient.pushMessage({ to, messages: [{ type: 'text', text: body.slice(0, 4900) }] });
      console.log(`[ALERT] sent to staff ${to.slice(0, 4)}...`);
    } catch (e) {
      console.error('[ALERT] FAILED to send to staff:', e.status || '', e.message, typeof e.body === 'string' ? e.body : JSON.stringify(e.body || ''));
    }
  }
}

async function handleEvent(event) {
  if (event.type !== 'message') return;
  const userId = event.source.userId;
  console.log(`[MSG] user=${userId}`); // tip: message the bot yourself to find your own user ID here
  const reply = (text) =>
    lineClient.replyMessage({ replyToken: event.replyToken, messages: [{ type: 'text', text: text.slice(0, 4900) }] });

  if (event.message.type === 'sticker') return;
  if (event.message.type !== 'text') {
    await notifyStaff(userId, `[${event.message.type}]`);
    return reply(FILE_REPLY);
  }

  const text = event.message.text;
  let answer = 'HANDOFF';
  if (!HANDOFF_WORDS.test(text)) {
    try {
      answer = await ask(userId, text);
    } catch (e) {
      console.error('Claude error', e.message);
    }
  }
  if (answer.trim().toUpperCase().startsWith('HANDOFF')) {
    await notifyStaff(userId, text);
    return reply(HANDOFF_REPLY);
  }
  if (answer.includes('[NOTIFY]')) {
    answer = answer.replace(/\[NOTIFY\]/g, '').trim();
    await notifyStaff(userId, text);
  }
  return reply(answer);
}

const app = express();
app.get('/', (_req, res) => res.send('Sorntex LINE assistant is running'));
// Note: line.middleware verifies the x-line-signature header for us.
app.post('/webhook', line.middleware(lineConfig), async (req, res) => {
  try {
    await Promise.all(req.body.events.map(handleEvent));
  } catch (e) {
    console.error(e);
  }
  res.sendStatus(200);
});
app.use((err, _req, res, _next) => {
  if (err instanceof line.SignatureValidationFailed) return res.sendStatus(401);
  console.error(err);
  res.sendStatus(500);
});

app.listen(process.env.PORT || 3000, () => console.log('Listening for LINE webhooks on /webhook'));
