/**
 * Writes made-up help desk exports to samples/. Everything here is invented:
 * the people, the school domain, the tickets. Same output every run.
 *
 *   node scripts/make-samples.ts
 *
 * Two files, shaped like a rolling twelve-month help desk export:
 *   tickets-sample.csv       as exported on 1 March 2027
 *   tickets-sample-next.csv  as exported on 1 April 2027 (new tickets, and older ones since closed)
 *
 * And one file that is nothing to do with tickets, for the Any spreadsheet report:
 *   generic-sample.csv       facilities work orders, July 2025 to March 2027
 */
import { mkdirSync, writeFileSync } from 'node:fs';

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32(20270301);
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
const between = (low: number, high: number) => low + random() * (high - low);

const PEOPLE = ['Avery Lindqvist', 'Jordan Okafor', 'Sam Whitlock', 'Priya Raman', 'Mateo Alvarez', 'Hana Sato', 'Noor Haddad', 'Eli Brandt', 'Rosa Castellan', 'Theo Nakamura', 'Imani Brooks', 'Lena Fischer'];
const AGENTS = [
  { name: 'Service Desk', email: 'servicedesk@example.edu', share: 0.72 },
  { name: 'Morgan Ellery', email: 'mellery@example.edu', share: 0.28 },
];
const TOPICS = [
  { weight: 16, tag: 'print', subjects: ['Cannot print to the library copier', 'Printer in room 14 is jammed', 'Toner low on the office copier'], hours: [0.5, 6] },
  { weight: 14, tag: 'identity', subjects: ['Password reset', 'Locked out of my account', 'Cannot sign in to email'], hours: [0.5, 30] },
  { weight: 13, tag: 'device-laptop', subjects: ['Laptop will not start', 'Laptop is very slow', 'Need a loaner laptop'], hours: [4, 90] },
  { weight: 11, tag: 'av-classroom', subjects: ['Projector in room 12 will not turn on', 'No sound from the classroom speakers', 'Need a display adapter'], hours: [2, 60] },
  { weight: 6, tag: 'device-chromebook', subjects: ['Chromebook screen is cracked', 'Chromebook will not charge'], hours: [48, 260] },
  { weight: 5, tag: 'network-lan', subjects: ['Wi-Fi keeps dropping in the gym', 'No internet in room 22'], hours: [0.5, 10] },
  { weight: 5, tag: 'app-academic', subjects: ['Gradebook will not load', 'Need access to the reading app'], hours: [1, 120] },
  { weight: 4, tag: 'phone-pa', subjects: ['Voicemail is not working', 'Classroom phone has no dial tone'], hours: [4, 150] },
  { weight: 8, tag: '', subjects: ['Question about the new sign-in page', 'Request for software install', 'Help with a shared calendar'], hours: [1, 70] },
] as const;
const TOTAL_WEIGHT = TOPICS.reduce((sum, t) => sum + t.weight, 0);

function pickTopic() {
  let roll = random() * TOTAL_WEIGHT;
  for (const topic of TOPICS) {
    roll -= topic.weight;
    if (roll <= 0) return topic;
  }
  return TOPICS[0];
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');
// The help desk writes dates as "19 Nov 2026 15:48".
const stamp = (ms: number) => {
  const d = new Date(ms);
  return `${two(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
};

interface Ticket {
  id: string;
  subject: string;
  message: string;
  requester: string;
  agent: (typeof AGENTS)[number];
  tag: string;
  priority: string;
  created: number;
  firstReply: number | null;
  closed: number | null;
  replies: number;
  notes: number;
}

function makeTickets(): Ticket[] {
  const tickets: Ticket[] = [];
  let number = 4200;
  const start = Date.UTC(2026, 0, 5);
  const end = Date.UTC(2027, 3, 1);
  for (let day = start; day < end; day += DAY) {
    const date = new Date(day);
    const weekday = date.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const month = date.getUTCMonth();
    const busy = month === 7 || month === 8 ? 2.3 : month === 6 || month === 11 ? 0.55 : 1;
    const count = Math.floor(between(0, 7) * busy + random() * 0.8);
    for (let i = 0; i < count; i++) {
      number += 1 + Math.floor(random() * 2);
      const topic = pickTopic();
      const requester = pick(PEOPLE);
      const created = day + Math.floor(between(7.5, 16.5) * HOUR / 60000) * 60000;
      const agent = random() < AGENTS[0].share ? AGENTS[0] : AGENTS[1];
      const replied = random() < 0.68;
      const firstReply = replied ? Math.round(between(0, 1) ** 2.2 * 900 + 4) : null;
      const neverCloses = random() < 0.006;
      // Most tickets close quickly; about one in seven waits on a part, a vendor or a reply.
      const slow = random() < 0.15 ? between(6, 16) : 1;
      const hours = (topic.hours[0] + between(0, 1) ** 2 * (topic.hours[1] - topic.hours[0])) * slow;
      const closed = neverCloses ? null : created + Math.round((hours * HOUR) / 60000) * 60000;
      const subject = pick(topic.subjects);
      tickets.push({
        id: `#HD${String(number).padStart(6, '0')}`,
        subject: `[Support Desk] ${subject}`,
        message: `Hi,\n${subject}. Could someone take a look?\n\nThanks,\n${requester.split(' ')[0]}\n`,
        requester,
        agent,
        tag: topic.tag,
        priority: random() < 0.08 ? 'High' : random() < 0.04 ? 'Critical' : 'Medium',
        created,
        firstReply,
        closed,
        replies: replied ? 1 + Math.floor(random() * 3) : 0,
        notes: random() < 0.3 ? 1 : 0,
      });
    }
  }
  return tickets;
}

const HEADER = ['Ticket ID', 'Ticket Subject', 'Original Message', 'Origin Category', 'Channel', 'Created By', 'Assigned Agent Name', 'Assigned Agent Email', 'Ticket Status', 'Status Behaviour', 'Ticket Priority', 'Ticket Tags', 'Ticket Category', 'Category Description', 'Created At', 'Last Updated At', 'Last Agent Reply At', 'Last Contact Reply At', 'Due Date', 'Response Time (Minutes)', 'First Response Time (Minutes)', 'Last Closed At', 'Last Closed By', 'Number of Agent Replies', 'Number of Agent Private Notes', 'Number of Contact Replies', 'Contact Name', 'Contact Email', 'Ticket Contact Group', 'Mobile', 'Work', 'Main', 'Home', 'Other', 'Time Spent (minutes)'];

const quote = (value: string | number | null) => {
  if (value === null) return '';
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The export as it would look on a given day: the twelve months before it, with each ticket's state on that day. */
function exportAsOf(tickets: Ticket[], asOf: number): string {
  const from = asOf - 365 * DAY;
  const lines = [HEADER.join(',')];
  const rows = tickets.filter((t) => t.created >= from && t.created < asOf).reverse();
  for (const t of rows) {
    const closed = t.closed !== null && t.closed <= asOf ? t.closed : null;
    const replyAt = t.firstReply !== null ? t.created + t.firstReply * 60000 : null;
    const replied = replyAt !== null && replyAt <= asOf;
    const status = closed !== null ? 'Closed' : replied ? 'In Progress' : 'New';
    const email = `${t.requester.toLowerCase().replace(/[^a-z]+/g, '.')}@example.edu`;
    lines.push(
      [
        t.id, t.subject, t.message, 'IT Support', 'email', t.requester, t.agent.name, t.agent.email, status,
        closed !== null ? 'Completed' : 'Pending', t.priority, t.tag, 'IT Support', null, stamp(t.created),
        stamp(closed ?? (replied ? replyAt! : t.created)), replied ? stamp(replyAt!) : null, stamp(t.created), null,
        replied ? `${t.firstReply}.0` : null, replied ? t.firstReply : null, closed !== null ? stamp(closed) : null,
        closed !== null ? t.agent.name : null, replied ? t.replies : 0, t.notes, 1, t.requester, email,
        null, null, null, null, null, null, closed !== null ? Math.round(between(2, 25)) : null,
      ]
        .map(quote)
        .join(','),
    );
  }
  return '﻿' + lines.join('\n') + '\n';
}

const tickets = makeTickets();
mkdirSync(new URL('../samples/', import.meta.url), { recursive: true });
const files: [string, number][] = [
  ['tickets-sample.csv', Date.UTC(2027, 2, 1, 8)],
  ['tickets-sample-next.csv', Date.UTC(2027, 3, 1, 8)],
];
for (const [name, asOf] of files) {
  const text = exportAsOf(tickets, asOf);
  writeFileSync(new URL(`../samples/${name}`, import.meta.url), text);
  console.log(`${name}: ${text.split('\n#HD').length - 1} tickets, ${Math.round(text.length / 1024)} KB`);
}

// A second, unrelated dataset: facilities work orders, with dates written the US way.
const workRandom = mulberry32(20250701);
const roll = () => workRandom();
const CATEGORIES = [
  { name: 'Plumbing', weight: 14, cost: [60, 900] },
  { name: 'Electrical', weight: 11, cost: [40, 700] },
  { name: 'Heating and cooling', weight: 9, cost: [120, 2400] },
  { name: 'Grounds', weight: 12, cost: [30, 500] },
  { name: 'Custodial', weight: 20, cost: [15, 160] },
  { name: 'Carpentry', weight: 6, cost: [50, 800] },
  { name: 'Safety', weight: 4, cost: [25, 400] },
] as const;
const BUILDINGS = ['Main Hall', 'Science Wing', 'Gymnasium', 'Library', 'Arts Center', 'Lower School'];
const CATEGORY_WEIGHT = CATEGORIES.reduce((sum, c) => sum + c.weight, 0);

function workOrders(): string {
  const lines = ['Work Order,Date,Category,Building,Cost,Status'];
  let number = 1000;
  const end = Date.UTC(2027, 2, 31);
  for (let day = Date.UTC(2025, 6, 1); day <= end; day += DAY) {
    const date = new Date(day);
    if (date.getUTCDay() === 0) continue;
    const month = date.getUTCMonth();
    // Summer is for projects; winter brings heating calls.
    const busy = month === 6 || month === 7 ? 1.7 : 1;
    const count = Math.floor(roll() * 2.6 * busy);
    for (let i = 0; i < count; i++) {
      let pick = roll() * CATEGORY_WEIGHT;
      let category: (typeof CATEGORIES)[number] = CATEGORIES[0];
      for (const c of CATEGORIES) {
        pick -= c.weight * (c.name === 'Heating and cooling' && (month >= 10 || month <= 1) ? 2.2 : 1);
        if (pick <= 0) {
          category = c;
          break;
        }
      }
      number += 1;
      const cost = Math.round(category.cost[0] + roll() ** 2.4 * (category.cost[1] - category.cost[0]));
      const building = BUILDINGS[Math.floor(roll() * BUILDINGS.length)];
      lines.push([`WO-${number}`, `${month + 1}/${date.getUTCDate()}/${date.getUTCFullYear()}`, category.name, building, `$${cost.toLocaleString('en-US')}`, day > end - 6 * DAY && roll() < 0.5 ? 'Open' : 'Done'].map(quote).join(','));
    }
  }
  return lines.join('\n') + '\n';
}

const generic = workOrders();
writeFileSync(new URL('../samples/generic-sample.csv', import.meta.url), generic);
console.log(`generic-sample.csv: ${generic.split('\n').length - 2} work orders, ${Math.round(generic.length / 1024)} KB`);
