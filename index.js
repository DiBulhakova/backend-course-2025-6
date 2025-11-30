'use strict';

const { Command } = require('commander');
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const multer = require('multer');
const swaggerUi = require('swagger-ui-express');

// ---------- CLI аргументи ----------
const program = new Command();

program
  .requiredOption('-h, --host <host>', 'Server host')
  .requiredOption('-p, --port <port>', 'Server port', v => parseInt(v, 10))
  .requiredOption('-c, --cache <dir>', 'Cache directory');

program.parse(process.argv);
const { host, port, cache } = program.opts();

const CACHE_DIR = path.resolve(cache);
if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

const DATA_FILE = path.join(CACHE_DIR, 'inventory.json');
const PHOTOS_DIR = path.join(CACHE_DIR, 'photos');
if (!fs.existsSync(PHOTOS_DIR)) {
  fs.mkdirSync(PHOTOS_DIR, { recursive: true });
}

// ---------- "база" у файлі ----------
function loadInventory() {
  if (!fs.existsSync(DATA_FILE)) return [];
  const raw = fs.readFileSync(DATA_FILE, 'utf-8');
  try { return JSON.parse(raw); } catch { return []; }
}

function saveInventory(items) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(items, null, 2), 'utf-8');
}

function findItem(id) {
  const items = loadInventory();
  const item = items.find(i => i.id === id);
  return { items, item };
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- Express + middleware ----------
const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// віддавати RegisterForm.html і SearchForm.html
app.use(express.static(__dirname));

// multer для фото
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, PHOTOS_DIR),
  filename: (req, file, cb) => cb(null, generateId() + path.extname(file.originalname) || '.jpg')
});
const upload = multer({ storage });

// Swagger 
let swaggerDoc = {};
try {
  swaggerDoc = require('./swagger.json');
} catch (_) {
  swaggerDoc = { openapi: '3.0.0', info: { title: 'Inventory', version: '1.0.0' }, paths: {} };
}
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDoc));

//  POST /register 
app.post('/register', upload.single('photo'), (req, res) => {
  const { inventory_name, description } = req.body;

  if (!inventory_name || inventory_name.trim() === '') {
    return res.status(400).json({ error: 'inventory_name is required' });
  }

  const items = loadInventory();
  const id = generateId();

  const item = {
    id,
    inventory_name,
    description: description || '',
    photo: req.file ? req.file.filename : null
  };

  items.push(item);
  saveInventory(items);

  const hostUrl = `${req.protocol}://${req.get('host')}`;
  const photoUrl = item.photo ? `${hostUrl}/inventory/${id}/photo` : null;

  res.status(201).json({
    id,
    inventory_name: item.inventory_name,
    description: item.description,
    photo: photoUrl
  });
});

// інші методи на /register → 405
app.all('/register', (req, res, next) => {
  if (req.method === 'POST') return next();
  res.status(405).json({ error: 'Method not allowed' });
});


// GET /inventory 
app.get('/inventory', (req, res) => {
  const items = loadInventory();
  const hostUrl = `${req.protocol}://${req.get('host')}`;

  const result = items.map(item => ({
    id: item.id,
    inventory_name: item.inventory_name,
    description: item.description,
    photo: item.photo ? `${hostUrl}/inventory/${item.id}/photo` : null
  }));

  res.status(200).json(result);
});

// інші методи на /inventory → 405
app.all('/inventory', (req, res, next) => {
  if (req.method === 'GET') return next();
  res.status(405).json({ error: 'Method not allowed' });
});


//  GET /inventory/:id 
app.get('/inventory/:id', (req, res) => {
  const { id } = req.params;
  const { item } = findItem(id);

  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  const hostUrl = `${req.protocol}://${req.get('host')}`;
  const photoUrl = item.photo ? `${hostUrl}/inventory/${id}/photo` : null;

  res.status(200).json({
    id: item.id,
    inventory_name: item.inventory_name,
    description: item.description,
    photo: photoUrl
  });
});

//  PUT /inventory/:id 
app.put('/inventory/:id', (req, res) => {
  const { id } = req.params;
  const { items, item } = findItem(id);

  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  const { inventory_name, description } = req.body;

  if (inventory_name !== undefined) item.inventory_name = inventory_name;
  if (description !== undefined) item.description = description;

  saveInventory(items);
  res.status(200).json(item);
});

//  DELETE /inventory/:id 
app.delete('/inventory/:id', (req, res) => {
  const { id } = req.params;
  const items = loadInventory();
  const index = items.findIndex(i => i.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Item not found' });
  }

  const [removed] = items.splice(index, 1);
  saveInventory(items);

  if (removed.photo) {
    const photoPath = path.join(PHOTOS_DIR, removed.photo);
    if (fs.existsSync(photoPath)) {
      fs.unlinkSync(photoPath);
    }
  }

  res.status(200).json({ message: 'Item deleted' });
});

// інші методи на /inventory/:id → 405
app.all('/inventory/:id', (req, res, next) => {
  if (['GET', 'PUT', 'DELETE'].includes(req.method)) return next();
  res.status(405).json({ error: 'Method not allowed' });
});



//  GET /inventory/:id/photo 
app.get('/inventory/:id/photo', (req, res) => {
  const { id } = req.params;
  const { item } = findItem(id);

  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  if (!item.photo) {
    return res.status(404).json({ error: 'Photo not found' });
  }

  const photoPath = path.join(PHOTOS_DIR, item.photo);

  if (!fs.existsSync(photoPath)) {
    return res.status(404).json({ error: 'Photo file missing' });
  }

  res.sendFile(photoPath);
});



//  PUT /inventory/:id/photo 
app.put('/inventory/:id/photo', upload.single('photo'), (req, res) => {
  const { id } = req.params;
  const { items, item } = findItem(id);

  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  // нове фото обов'язкове
  if (!req.file) {
    return res.status(400).json({ error: 'Photo file is required' });
  }

  // видалити старе фото, якщо воно було
  if (item.photo) {
    const oldPath = path.join(PHOTOS_DIR, item.photo);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }

  // оновлюємо запис
  item.photo = req.file.filename;
  saveInventory(items);

  const hostUrl = `${req.protocol}://${req.get('host')}`;
  const photoUrl = `${hostUrl}/inventory/${id}/photo`;

  res.status(200).json({
    message: 'Photo updated',
    photo: photoUrl
  });
});


// POST /search 
app.post('/search', (req, res) => {
  const { id, has_photo } = req.body;
  const { item } = findItem(id);

  if (!item) {
    return res.status(404).send('Item not found');
  }

  let text = `ID: ${item.id}\nName: ${item.inventory_name}\nDescription: ${item.description}`;

  if (has_photo) {
    const hostUrl = `${req.protocol}://${req.get('host')}`;
    const photoUrl = item.photo ? `${hostUrl}/inventory/${item.id}/photo` : 'no photo';
    text += `\nPhoto: ${photoUrl}`;
  }

  res.status(200).type('text/plain').send(text);
});

// інші методи на /search → 405
app.all('/search', (req, res, next) => {
  if (req.method === 'POST') return next();
  res.status(405).json({ error: 'Method not allowed' });
});






// інші методи → 405
app.all('/inventory/:id/photo', (req, res, next) => {
  if (['GET', 'PUT'].includes(req.method)) return next();
  res.status(405).json({ error: 'Method not allowed' });
});







// 404 за замовчуванням
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

//  HTTP-сервер 
const server = http.createServer(app);

server.listen(port, host, () => {
  console.log(`Server running at http://${host}:${port}/`);
  console.log(`Cache directory: ${CACHE_DIR}`);
});
