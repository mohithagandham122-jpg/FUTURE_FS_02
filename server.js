const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const port = process.env.PORT || 3000;
const dataFile = path.join(__dirname, 'data', 'leads.json');

const adminUsername = process.env.ADMIN_USERNAME || 'admin';
const adminPassword = process.env.ADMIN_PASSWORD || 'ChangeMe123!';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'crm-secret-key',
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: true }
  })
);
app.use(express.static(path.join(__dirname, 'public')));

function ensureDataFile() {
  if (!fs.existsSync(path.dirname(dataFile))) {
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  }

  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, '[]', 'utf8');
  }
}

function readLeads() {
  ensureDataFile();
  return JSON.parse(fs.readFileSync(dataFile, 'utf8'));
}

function writeLeads(leads) {
  ensureDataFile();
  fs.writeFileSync(dataFile, JSON.stringify(leads, null, 2), 'utf8');
}

function createId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function requireAuth(req, res, next) {
  if (req.session && req.session.admin) {
    return next();
  }

  return res.status(401).json({ error: 'Authentication required' });
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/session', (req, res) => {
  res.json({ authenticated: Boolean(req.session.admin), user: req.session.admin?.username || null });
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;

  if (username === adminUsername && password === adminPassword) {
    req.session.admin = { username };
    return res.json({ ok: true, user: username });
  }

  return res.status(401).json({ error: 'Invalid credentials' });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

app.get('/api/leads', requireAuth, (req, res) => {
  const leads = readLeads().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(leads);
});

app.post('/api/leads', requireAuth, (req, res) => {
  const { name, email, source, status = 'new', notes = '' } = req.body;

  if (!name || !email || !source) {
    return res.status(400).json({ error: 'Name, email, and source are required' });
  }

  const leads = readLeads();
  const newLead = {
    id: createId('lead'),
    name,
    email,
    source,
    status,
    createdAt: new Date().toISOString(),
    notes: notes ? [{ id: createId('note'), text: notes, createdAt: new Date().toISOString() }] : [],
    followUps: []
  };

  leads.unshift(newLead);
  writeLeads(leads);
  res.status(201).json(newLead);
});

app.patch('/api/leads/:id/status', requireAuth, (req, res) => {
  const { status } = req.body;
  const allowedStatuses = ['new', 'contacted', 'converted'];

  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  const leads = readLeads();
  const lead = leads.find((item) => item.id === req.params.id);

  if (!lead) {
    return res.status(404).json({ error: 'Lead not found' });
  }

  lead.status = status;
  writeLeads(leads);
  res.json(lead);
});

app.post('/api/leads/:id/notes', requireAuth, (req, res) => {
  const { text } = req.body;
  if (!text) {
    return res.status(400).json({ error: 'Note text is required' });
  }

  const leads = readLeads();
  const lead = leads.find((item) => item.id === req.params.id);

  if (!lead) {
    return res.status(404).json({ error: 'Lead not found' });
  }

  lead.notes.unshift({ id: createId('note'), text, createdAt: new Date().toISOString() });
  writeLeads(leads);
  res.status(201).json(lead);
});

app.post('/api/leads/:id/follow-ups', requireAuth, (req, res) => {
  const { scheduledFor, notes } = req.body;
  if (!scheduledFor || !notes) {
    return res.status(400).json({ error: 'Follow-up date and notes are required' });
  }

  const leads = readLeads();
  const lead = leads.find((item) => item.id === req.params.id);

  if (!lead) {
    return res.status(404).json({ error: 'Lead not found' });
  }

  lead.followUps.unshift({
    id: createId('followup'),
    scheduledFor,
    notes,
    completed: false,
    createdAt: new Date().toISOString()
  });

  writeLeads(leads);
  res.status(201).json(lead);
});

app.patch('/api/leads/:id/follow-ups/:followUpId', requireAuth, (req, res) => {
  const leads = readLeads();
  const lead = leads.find((item) => item.id === req.params.id);

  if (!lead) {
    return res.status(404).json({ error: 'Lead not found' });
  }

  const followUp = lead.followUps.find((item) => item.id === req.params.followUpId);
  if (!followUp) {
    return res.status(404).json({ error: 'Follow-up not found' });
  }

  followUp.completed = !followUp.completed;
  writeLeads(leads);
  res.json(lead);
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port, () => {
  console.log(`CRM server listening on http://localhost:${port}`);
  console.log(`Demo admin login: ${adminUsername}/${adminPassword}`);
});
