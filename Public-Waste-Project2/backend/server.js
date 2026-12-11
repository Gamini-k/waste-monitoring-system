const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');

const app = express();
const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(DATA_DIR, {recursive:true});
fs.mkdirSync(UPLOAD_DIR, {recursive:true});

const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || 'development-only-secret-change-before-deployment-32';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@example.com').toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeThisAdminPassword123!';
const ADMIN_NAME = process.env.ADMIN_NAME || 'System Administrator';
const NOMINATIM_URL = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org/reverse';

function loadDB() {
  if (!fs.existsSync(DB_FILE)) return {users:[], reports:[]};
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { throw new Error('backend/data/db.json is invalid JSON. Back it up and repair or remove it.'); }
}
let db = loadDB();
function saveDB() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), {mode:0o600});
  fs.renameSync(tmp, DB_FILE);
}
function publicUser(u) { return {id:u.id, name:u.name, email:u.email, role:u.role, createdAt:u.createdAt}; }
function initAdmin() {
  const existing = db.users.find(u => u.email === ADMIN_EMAIL);
  if (!existing) {
    db.users.push({id:crypto.randomUUID(), name:ADMIN_NAME, email:ADMIN_EMAIL,
      passwordHash:bcrypt.hashSync(ADMIN_PASSWORD, 12), role:'admin', createdAt:new Date().toISOString()});
    saveDB();
    console.log(`Admin account initialized: ${ADMIN_EMAIL}`);
    if (!process.env.ADMIN_PASSWORD) console.warn('WARNING: using default admin password. Set ADMIN_PASSWORD in .env before deployment.');
  } else if (existing.role !== 'admin') {
    existing.role = 'admin'; saveDB();
  }
}
initAdmin();

app.use(helmet({crossOriginResourcePolicy:{policy:'cross-origin'}}));
app.use(cors({origin:true}));
app.use(express.json({limit:'1mb'}));
app.use('/api/auth', rateLimit({windowMs:15*60*1000, limit:60, standardHeaders:true, legacyHeaders:false}));
app.use('/uploads', express.static(UPLOAD_DIR, {dotfiles:'deny', index:false}));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
});
const upload = multer({
  storage,
  limits:{fileSize:5*1024*1024, files:1},
  fileFilter: (_req, file, cb) => {
    if (!['image/jpeg','image/png','image/webp'].includes(file.mimetype)) return cb(new Error('Only JPG, PNG, or WEBP images are allowed.'));
    cb(null, true);
  }
});

function auth(req,res,next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({error:'Please log in to continue.'});
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.users.find(u => u.id === payload.id);
    if (!user) return res.status(401).json({error:'Account no longer exists.'});
    req.user = user; next();
  } catch { return res.status(401).json({error:'Your session expired. Please log in again.'}); }
}
function adminOnly(req,res,next) {
  if (req.user.role !== 'admin') return res.status(403).json({error:'Administrator access required.'});
  next();
}
function cleanText(value, max=1000) { return String(value || '').trim().slice(0,max); }

function validGPS(latitude, longitude, accuracy, placeName, capturedAt) {
  if (latitude === undefined || latitude === null || String(latitude).trim() === '' ||
      longitude === undefined || longitude === null || String(longitude).trim() === '') return null;
  const lat=Number(latitude), lng=Number(longitude), acc=Number(accuracy);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  const now=Date.now(), captured=Date.parse(capturedAt);
  const gps={latitude:lat, longitude:lng, accuracy:Number.isFinite(acc)?acc:null,
    capturedAt:Number.isFinite(captured)&&captured<=now+60000&&captured>=now-300000?new Date(captured).toISOString():new Date(now).toISOString()};
  const name=cleanText(placeName,250);
  if(name) gps.placeName=name;
  return gps;
}

const geocodeCache=new Map();
const geocodeInFlight=new Map();
let geocodeQueue=Promise.resolve();
let geocodeQueueLength=0;
let lastGeocodeRequestAt=0;
async function reverseGeocode(latitude,longitude) {
  const key=latitude.toFixed(5)+','+longitude.toFixed(5);
  if(geocodeCache.has(key)) return geocodeCache.get(key);
  if(geocodeInFlight.has(key)) return geocodeInFlight.get(key);
  if(geocodeQueueLength>=10) throw new Error('Place-name lookup queue is busy. Try again later.');
  geocodeQueueLength++;
  const request=geocodeQueue.then(async()=>{
    const wait=Math.max(0,1000-(Date.now()-lastGeocodeRequestAt));
    if(wait) await new Promise(resolve=>setTimeout(resolve,wait));
    lastGeocodeRequestAt=Date.now();
    const url=new URL(NOMINATIM_URL);
    url.search=new URLSearchParams({format:'jsonv2',lat:String(latitude),lon:String(longitude),zoom:'16'}).toString();
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try {
      const response=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Public-Waste-Collection-Monitoring/1.0'},signal:controller.signal});
      if(!response.ok) throw new Error('Place-name service returned HTTP '+response.status+'.');
      const result=await response.json();
      const placeName=cleanText(result.display_name,250);
      if(!placeName) throw new Error('No place name was found for these coordinates.');
      return placeName;
    } finally { clearTimeout(timeout); }
  });
  geocodeInFlight.set(key,request);
  geocodeQueue=request.catch(()=>{});
  try {
    const placeName=await request;
    if(geocodeCache.size>=1000) geocodeCache.delete(geocodeCache.keys().next().value);
    geocodeCache.set(key,placeName);
    return placeName;
  } finally {
    geocodeInFlight.delete(key);
    geocodeQueueLength--;
  }
}

app.get('/api/health', (_req,res) => res.json({ok:true, name:'Public Waste Collection Monitoring System'}));

app.post('/api/geocode/reverse',auth,async(req,res)=>{
  const latitude=Number(req.body.latitude), longitude=Number(req.body.longitude);
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude < -90||latitude > 90||longitude < -180||longitude > 180) {
    return res.status(400).json({error:'Enter valid GPS coordinates for place-name lookup.'});
  }
  try { res.json({placeName:await reverseGeocode(latitude,longitude)}); }
  catch(err) {
    console.warn('Reverse geocoding failed:',err.message);
    res.status(502).json({error:'Place-name lookup is unavailable. GPS coordinates can still be submitted.'});
  }
});

app.post('/api/auth/register', async (req,res) => {
  const name = cleanText(req.body.name,80);
  const email = cleanText(req.body.email,160).toLowerCase();
  const password = String(req.body.password || '');
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8)
    return res.status(400).json({error:'Enter a name, valid email, and password with at least 8 characters.'});
  if (db.users.some(u => u.email === email)) return res.status(409).json({error:'An account with this email already exists.'});
  const user = {id:crypto.randomUUID(),name,email,passwordHash:await bcrypt.hash(password,12),role:'user',createdAt:new Date().toISOString()};
  db.users.push(user); saveDB();
  const token = jwt.sign({id:user.id},JWT_SECRET,{expiresIn:'12h'});
  res.status(201).json({token,user:publicUser(user)});
});

app.post('/api/auth/register-worker', async (req,res) => {
  const name = cleanText(req.body.name,80);
  const email = cleanText(req.body.email,160).toLowerCase();
  const password = String(req.body.password || '');
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8)
    return res.status(400).json({error:'Enter a name, valid email, and password with at least 8 characters.'});
  if (db.users.some(u => u.email === email)) return res.status(409).json({error:'An account with this email already exists.'});
  const user = {id:crypto.randomUUID(),name,email,passwordHash:await bcrypt.hash(password,12),role:'worker',createdAt:new Date().toISOString()};
  db.users.push(user); saveDB();
  const token = jwt.sign({id:user.id},JWT_SECRET,{expiresIn:'12h'});
  res.status(201).json({token,user:publicUser(user)});
});

app.post('/api/auth/login', async (req,res) => {
  const email = cleanText(req.body.email,160).toLowerCase();
  const password = String(req.body.password || '');
  const module = req.body.module || 'user';
  if (!['user','worker','admin'].includes(module)) return res.status(400).json({error:'Invalid login module.'});
  const user = db.users.find(u => u.email === email);
  if (!user || !(await bcrypt.compare(password,user.passwordHash))) return res.status(401).json({error:'Email or password is incorrect.'});
  if (user.role !== module) {
    const loginPage = user.role === 'admin' ? 'administrator' : user.role;
    return res.status(403).json({error:`This is a ${loginPage} account. Use the ${loginPage} login.`});
  }
  const token = jwt.sign({id:user.id},JWT_SECRET,{expiresIn:'12h'});
  res.json({token,user:publicUser(user)});
});

app.get('/api/auth/me',auth,(req,res)=>res.json({user:publicUser(req.user)}));

app.post('/api/reports',auth,upload.single('photo'),(req,res) => {
  const location = cleanText(req.body.location,250);
  const description = cleanText(req.body.description,1500);
  const wasteType = cleanText(req.body.wasteType,80) || 'General waste';
  const gpsLocation = validGPS(req.body.latitude, req.body.longitude, req.body.accuracy, req.body.placeName, req.body.capturedAt);
  if (location.length < 3 || description.length < 5) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(400).json({error:'Enter a location and a description of at least 5 characters.'});
  }
  if (!gpsLocation) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(400).json({error:'Allow GPS location access and try submitting the report again.'});
  }
  const report = {id:crypto.randomUUID(), reportNo:'WST-'+Date.now().toString().slice(-8),
    userId:req.user.id, location, description, wasteType,
    photo:req.file ? '/uploads/'+req.file.filename : null,
    gpsLocation,
    status:'Pending', priority:'Normal', assignedWorker:'', adminNote:'',
    createdAt:new Date().toISOString(), updatedAt:new Date().toISOString(), completedAt:null,
    history:[{status:'Pending',at:new Date().toISOString(),note:'Report submitted'}]};
  db.reports.unshift(report); saveDB();
  res.status(201).json({report});
});

app.get('/api/reports/mine',auth,(req,res) => {
  const reports = db.reports.filter(r=>r.userId===req.user.id);
  res.json({reports,total:reports.length});
});

app.get('/api/worker/tasks',auth,(req,res) => {
  if (req.user.role !== 'worker') return res.status(403).json({error:'Worker access required.'});
  const reports = db.reports.filter(r => (r.assignedWorker || '').trim().toLowerCase() === req.user.name.trim().toLowerCase());
  res.json({reports});
});
app.patch('/api/worker/tasks/:id',auth,upload.single('afterPhoto'),(req,res) => {
  if (req.user.role !== 'worker') return res.status(403).json({error:'Worker access required.'});
  const report = db.reports.find(r => r.id === req.params.id && (r.assignedWorker || '').trim().toLowerCase() === req.user.name.trim().toLowerCase());
  if (!report) { if(req.file) fs.unlinkSync(req.file.path); return res.status(404).json({error:'Assigned task not found.'}); }
  const status = cleanText(req.body.status,30);
  if (!['In Progress','Completed'].includes(status)) { if(req.file) fs.unlinkSync(req.file.path); return res.status(400).json({error:'Workers can set status to In Progress or Completed.'}); }
  if (status==='Completed') {
    const gps=validGPS(req.body.latitude,req.body.longitude,req.body.accuracy,req.body.placeName,req.body.capturedAt);
    if (!req.file || !gps) { if(req.file) fs.unlinkSync(req.file.path); return res.status(400).json({error:'Upload an after-cleaning photo and allow GPS location to complete this task.'}); }
    report.afterPhoto='/uploads/'+req.file.filename;
    report.completionGpsLocation=gps;
    report.completionPhotoAt=new Date().toISOString();
    report.reviewStatus='Awaiting user review';
  } else if(req.file) { fs.unlinkSync(req.file.path); }
  report.status=status; report.updatedAt=new Date().toISOString();
  report.completedAt=status==='Completed'?report.updatedAt:null;
  report.history=report.history||[]; report.history.push({status,at:report.updatedAt,note:status==='Completed'?'Worker uploaded completion photo and GPS location':'Updated by worker '+req.user.name});
  saveDB(); res.json({report});
});

app.patch('/api/reports/:id/review',auth,(req,res) => {
  const report=db.reports.find(r=>r.id===req.params.id && r.userId===req.user.id);
  if(!report) return res.status(404).json({error:'Report not found.'});
  if(report.status!=='Completed' || !report.afterPhoto) return res.status(400).json({error:'The worker must submit a completion photo before review.'});
  const decision=cleanText(req.body.decision,20);
  const feedback=cleanText(req.body.feedback,1000);
  if(!['Accepted','Rejected'].includes(decision)) return res.status(400).json({error:'Choose accept or reject.'});
  if(decision==='Rejected' && feedback.length<3) return res.status(400).json({error:'Please explain why the work is not complete.'});
  report.reviewStatus=decision; report.userFeedback=feedback; report.reviewedAt=new Date().toISOString();
  if(decision==='Rejected') report.status='Rejected';
  report.updatedAt=report.reviewedAt;
  report.history=report.history||[]; report.history.push({status:report.status,at:report.reviewedAt,note:decision==='Rejected'?'Rejected by user: '+feedback:'Completion accepted by user'});
  saveDB(); res.json({report});
});

app.get('/api/admin/summary',auth,adminOnly,(req,res) => {
  const reports=db.reports;
  res.json({users:db.users.filter(u=>u.role==='user').length,total:reports.length,
    pending:reports.filter(r=>r.status==='Pending').length,
    assigned:reports.filter(r=>r.status==='Assigned').length,
    inProgress:reports.filter(r=>r.status==='In Progress').length,
    completed:reports.filter(r=>r.status==='Completed').length});
});
app.get('/api/admin/users',auth,adminOnly,(req,res) => {
  const users=db.users.filter(u=>u.role==='user').map(u=>({...publicUser(u),reportCount:db.reports.filter(r=>r.userId===u.id).length}));
  res.json({users});
});
app.get('/api/admin/reports',auth,adminOnly,(req,res) => {
  const reports=db.reports.map(r=>({...r,user:publicUser(db.users.find(u=>u.id===r.userId)||{id:r.userId,name:'Unknown',email:'',role:'user',createdAt:''})}));
  res.json({reports});
});
app.patch('/api/admin/reports/:id',auth,adminOnly,(req,res) => {
  const report=db.reports.find(r=>r.id===req.params.id);
  if (!report) return res.status(404).json({error:'Report not found.'});
  const allowed=['Pending','Assigned','In Progress','Completed','Rejected'];
  const status=cleanText(req.body.status,30);
  const worker=cleanText(req.body.assignedWorker,100);
  const priority=cleanText(req.body.priority,20);
  const note=cleanText(req.body.adminNote,500);
  if (!allowed.includes(status)) return res.status(400).json({error:'Invalid status.'});
  if (priority && !['Low','Normal','High','Urgent'].includes(priority)) return res.status(400).json({error:'Invalid priority.'});
  report.status=status;
  if (req.body.assignedWorker !== undefined) report.assignedWorker=worker;
  if (priority) report.priority=priority;
  if (req.body.adminNote !== undefined) report.adminNote=note;
  report.updatedAt=new Date().toISOString();
  report.completedAt=status==='Completed' ? (report.completedAt || report.updatedAt) : null;
  report.history.push({status,at:report.updatedAt,note:note || (worker ? `Assigned to ${worker}` : 'Status updated')});
  saveDB(); res.json({report});
});

app.use('/api',(_req,res)=>res.status(404).json({error:'API endpoint not found.'}));
app.use((err,_req,res,_next)=>{
  const message = err instanceof multer.MulterError ? (err.code==='LIMIT_FILE_SIZE'?'Image must be 5 MB or smaller.':'Upload failed.') : (err.message || 'Server error.');
  res.status(400).json({error:message});
});
app.use(express.static(path.join(ROOT,'frontend')));
app.get('*',(_req,res)=>res.sendFile(path.join(ROOT,'frontend','index.html')));

app.listen(PORT,()=>console.log(`Public Waste Collection Monitoring running at http://localhost:${PORT}`));
