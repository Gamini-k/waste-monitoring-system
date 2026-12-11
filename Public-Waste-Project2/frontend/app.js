const API = '/api';
const tokenKey = 'cleancity_token';
const userKey = 'cleancity_user';
const getToken = () => localStorage.getItem(tokenKey);
const getUser = () => { try { return JSON.parse(localStorage.getItem(userKey)||'null'); } catch { return null; } };
function setSession(data) { localStorage.setItem(tokenKey,data.token); localStorage.setItem(userKey,JSON.stringify(data.user)); }
function logout() { localStorage.removeItem(tokenKey); localStorage.removeItem(userKey); location.href='login.html'; }
async function api(path, options={}) {
  const headers = new Headers(options.headers || {});
  if (getToken()) headers.set('Authorization','Bearer '+getToken());
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type','application/json');
  const res = await fetch(API+path,{...options,headers});
  const data = await res.json().catch(()=>({error:'Unexpected server response.'}));
  if (res.status===401 && getToken()) { localStorage.removeItem(tokenKey); localStorage.removeItem(userKey); }
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
function getCurrentGPS(){return new Promise((resolve,reject)=>{
  if(window.isSecureContext===false)return reject(new Error('Location access requires HTTPS, or localhost for local testing.'));
  if(!navigator.geolocation)return reject(new Error('GPS is not supported by this browser. Open the site over HTTPS and allow location access.'));
  navigator.geolocation.getCurrentPosition(
    p=>resolve({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,capturedAt:new Date(p.timestamp).toISOString()}),
    error=>{
      const messages={
        1:'Location permission was denied. Allow location access in your browser settings and try again.',
        2:'Your device could not determine your location. Check that location services are enabled and try again.',
        3:'Getting your location took too long. Move to an area with a clearer GPS signal and try again.'
      };
      reject(new Error(messages[error.code]||'Unable to get your location. Check your location settings and try again.'));
    },
    {enableHighAccuracy:true,timeout:30000,maximumAge:0}
  );
});}
async function getPlaceName(gps) {
  const result=await api('/geocode/reverse',{method:'POST',body:JSON.stringify({latitude:gps.latitude,longitude:gps.longitude})});
  return result.placeName;
}
function showMessage(form,msg) { const el=form.querySelector('.form-message'); if(el) el.textContent=msg||''; }
function escapeHtml(value='') { return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function dateText(date) { try { return new Date(date).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}); } catch { return ''; } }
function dateOnly(date) { try { return new Date(date).toLocaleDateString(undefined,{dateStyle:'medium'}); } catch { return ''; } }
function gpsCaptureText(date) { const value=new Date(date); return Number.isNaN(value.getTime())?'':value.toLocaleString(undefined,{weekday:'long',year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}); }
function appendGpsPlaceName(container,gps) {
  if(!gps||!gps.placeName)return;
  const meta=document.createElement('p');
  meta.className='report-meta';
  meta.append(document.createTextNode('Place: '+gps.placeName+' · '));
  const attribution=document.createElement('a');
  attribution.href='https://www.openstreetmap.org/copyright';
  attribution.target='_blank';
  attribution.rel='noopener';
  attribution.textContent='© OpenStreetMap contributors';
  meta.append(attribution);
  container.append(meta);
}
function statusClass(status) { return 'status-'+status.toLowerCase().replace(/\s+/g,'-'); }
function statusBadge(status) { return `<span class="status ${statusClass(status)}">${escapeHtml(status)}</span>`; }
function toast(message,error=false) { const el=document.createElement('div');el.className='toast'+(error?' error':'');el.textContent=message;document.body.appendChild(el);setTimeout(()=>el.remove(),3500); }
function requireUser() {
  const user=getUser();
  if(!getToken()||!user) { location.href='login.html'; return null; }
  if(user.role==='admin' && !location.pathname.endsWith('admin.html')) { location.href='admin.html'; return null; }
  if(user.role==='worker' && !location.pathname.endsWith('worker.html')) { location.href='worker.html'; return null; }
  if(user.role==='user' && (location.pathname.endsWith('admin.html') || location.pathname.endsWith('worker.html'))) { location.href='dashboard.html'; return null; }
  return user;
}
document.querySelectorAll('[data-logout]').forEach(b=>b.addEventListener('click',logout));

const loginForm=document.querySelector('#loginForm');
if(loginForm) loginForm.addEventListener('submit',async e=>{
  e.preventDefault();showMessage(loginForm,'');
  const submit=loginForm.querySelector('button[type=submit]');submit.disabled=true;submit.textContent='Signing in…';
  try { const fd=new FormData(loginForm);const data=await api('/auth/login',{method:'POST',body:JSON.stringify({email:fd.get('email'),password:fd.get('password'),module:loginForm.dataset.loginModule||'user'})});setSession(data);location.href=data.user.role==='admin'?'admin.html':(data.user.role==='worker'?'worker.html':'dashboard.html'); }
  catch(err){showMessage(loginForm,err.message);}
  finally{submit.disabled=false;submit.innerHTML='Sign in <span>→</span>';}
});
const registerForm=document.querySelector('#registerForm');
if(registerForm) registerForm.addEventListener('submit',async e=>{
  e.preventDefault();showMessage(registerForm,'');
  const submit=registerForm.querySelector('button[type=submit]');submit.disabled=true;submit.textContent='Creating account…';
  try {const fd=new FormData(registerForm);const data=await api('/auth/register',{method:'POST',body:JSON.stringify({name:fd.get('name'),email:fd.get('email'),password:fd.get('password')})});setSession(data);location.href='dashboard.html';}
  catch(err){showMessage(registerForm,err.message);}
  finally{submit.disabled=false;submit.innerHTML='Create account <span>→</span>';}
});

const workerRegisterForm=document.querySelector('#workerRegisterForm');
if(workerRegisterForm) workerRegisterForm.addEventListener('submit',async e=>{
 e.preventDefault();showMessage(workerRegisterForm,'');const submit=workerRegisterForm.querySelector('button[type=submit]');submit.disabled=true;submit.textContent='Creating account…';
 try{const fd=new FormData(workerRegisterForm);const data=await api('/auth/register-worker',{method:'POST',body:JSON.stringify({name:fd.get('name'),email:fd.get('email'),password:fd.get('password')})});setSession(data);location.href='worker.html';}
 catch(err){showMessage(workerRegisterForm,err.message);}finally{submit.disabled=false;submit.innerHTML='Create worker account <span>→</span>';}
});

const reportForm=document.querySelector('#reportForm');
if(reportForm){
  const user=requireUser();
  if(user) reportForm.addEventListener('submit',async e=>{
    e.preventDefault();showMessage(reportForm,'');
    const submit=reportForm.querySelector('button[type=submit]');submit.disabled=true;submit.textContent='Submitting…';
    try {
      submit.textContent='Capturing GPS…';
      const gps=await getCurrentGPS();
      let placeName='';
      let placeLookupFailed=false;
      try { submit.textContent='Looking up place name…';placeName=await getPlaceName(gps); }
      catch(err) { placeLookupFailed=true;console.warn('GPS place-name lookup failed:',err); }
      submit.textContent='Submitting report…';
      const fd=new FormData(reportForm);
      fd.set('latitude',gps.latitude);fd.set('longitude',gps.longitude);fd.set('accuracy',gps.accuracy);fd.set('capturedAt',gps.capturedAt);fd.set('placeName',placeName);
      const data=await api('/reports',{method:'POST',body:fd});
      toast(placeLookupFailed?'Report submitted. GPS coordinates saved, but place-name lookup failed.':`Report ${data.report.reportNo} submitted successfully.`,placeLookupFailed);
      setTimeout(()=>location.href='dashboard.html',placeLookupFailed?3000:900);
    }
    catch(err){showMessage(reportForm,err.message);}
    finally{submit.disabled=false;submit.innerHTML='Submit report <span>→</span>';}
  });
}

const myReports=document.querySelector('#myReports');
if(myReports){
  const user=requireUser();
  if(user){
    const welcome=document.querySelector('#welcomeName');if(welcome)welcome.textContent='Hi, '+user.name.split(' ')[0];
    (async()=>{try{
      const {reports,total}=await api('/reports/mine');
      document.querySelector('#myTotal').textContent=total;
      document.querySelector('#myPending').textContent=reports.filter(r=>r.status==='Pending').length;
      document.querySelector('#myProgress').textContent=reports.filter(r=>['Assigned','In Progress'].includes(r.status)).length;
      document.querySelector('#myCompleted').textContent=reports.filter(r=>r.status==='Completed').length;
      if(!reports.length){myReports.innerHTML='<div class="empty-state"><strong>No reports yet</strong>When you report a waste collection issue, it will appear here.<br><br><a class="btn btn-small" href="report.html">Submit your first report →</a></div>';return;}
      myReports.innerHTML=reports.map(r=>`<article class="report-card"><div><div class="report-title"><h3>${escapeHtml(r.location)}</h3>${statusBadge(r.status)}</div><div class="report-meta">${escapeHtml(r.reportNo)} · ${escapeHtml(r.wasteType)} · Submitted ${dateText(r.createdAt)}</div><p class="report-description">${escapeHtml(r.description)}</p>${r.assignedWorker?`<p class="report-meta">Assigned worker: <strong>${escapeHtml(r.assignedWorker)}</strong></p>`:''}${r.adminNote?`<p class="report-meta">Update: ${escapeHtml(r.adminNote)}</p>`:''}${r.photo?`<div><strong>Before cleaning</strong><br><img class="report-photo" src="${r.photo}" alt="Waste before cleaning"></div>`:''}${r.gpsLocation?`<p class="report-meta">Report GPS: ${Number(r.gpsLocation.latitude).toFixed(6)}, ${Number(r.gpsLocation.longitude).toFixed(6)}${r.gpsLocation.capturedAt?' · '+gpsCaptureText(r.gpsLocation.capturedAt):''}</p>`:''}${r.afterPhoto?`<div><strong>After cleaning</strong><br><img class="report-photo" src="${r.afterPhoto}" alt="Waste after cleaning"></div><p class="report-meta">Worker GPS: ${Number(r.completionGpsLocation.latitude).toFixed(6)}, ${Number(r.completionGpsLocation.longitude).toFixed(6)}${r.completionGpsLocation.capturedAt?' · '+gpsCaptureText(r.completionGpsLocation.capturedAt):''}</p><p class="report-meta">Review: <strong>${escapeHtml(r.reviewStatus||'Awaiting user review')}</strong></p>${r.userFeedback?`<p class="report-meta">Your feedback: ${escapeHtml(r.userFeedback)}</p>`:''}${r.reviewStatus==='Awaiting user review'?`<div class="review-controls" data-review-id="${escapeHtml(r.id)}"><textarea class="review-feedback" rows="2" placeholder="Tell us what needs improvement if the work is not complete"></textarea><button class="btn btn-small accept-work" type="button">Accept work</button><button class="btn btn-small btn-outline reject-work" type="button">Reject and send feedback</button></div>`:''}`:''}</div><span class="report-number">${r.completedAt?'Completed '+dateOnly(r.completedAt):'Updated '+dateOnly(r.updatedAt)}</span></article>`).join('');
      reports.forEach((report,index)=>{
        const details=myReports.children[index].querySelector('.report-title').parentElement;
        appendGpsPlaceName(details,report.gpsLocation);
        appendGpsPlaceName(details,report.completionGpsLocation);
      });
    }catch(err){myReports.innerHTML=`<div class="error-box">${escapeHtml(err.message)}</div>`;} })();
  }
}


  if(myReports) myReports.addEventListener('click',async e=>{const box=e.target.closest('[data-review-id]');if(!box)return;const accept=e.target.closest('.accept-work'),reject=e.target.closest('.reject-work');if(!accept&&!reject)return;const decision=accept?'Accepted':'Rejected';const feedback=box.querySelector('.review-feedback').value;if(reject&&!feedback.trim()){toast('Please enter feedback before rejecting.',true);return;}try{await api('/reports/'+encodeURIComponent(box.dataset.reviewId)+'/review',{method:'PATCH',body:JSON.stringify({decision,feedback})});toast(decision==='Accepted'?'Completion accepted.':'Work rejected. Your feedback was sent.');location.reload();}catch(err){toast(err.message,true);}});


const workerTasks=document.querySelector('#workerTasks');
if(workerTasks){
 const user=requireUser();
 if(user){
  const welcome=document.querySelector('#workerWelcome');if(welcome)welcome.textContent='Hi, '+user.name;
  const notices=document.querySelector('#workerNotices'),count=document.querySelector('#workerNoticeCount'),noticeText=document.querySelector('#workerNoticeText');
  const seenKey='cleancity_seen_assignments_'+user.id;let seen=new Set(JSON.parse(localStorage.getItem(seenKey)||'[]'));let first=true;
  async function loadWorkerTasks(){
   try{
    const {reports}=await api('/worker/tasks');const newOnes=first?[]:reports.filter(r=>!seen.has(r.id));
    if(newOnes.length){
     newOnes.forEach(r=>toast('New task assigned: '+r.location));
     const prior=notices.dataset.html||'';
     notices.innerHTML=newOnes.map(r=>`<article class="admin-report"><div class="admin-report-head"><div><span class="report-number">NEW ASSIGNMENT · ${dateText(r.updatedAt)}</span><h3>${escapeHtml(r.location)}</h3><div class="report-meta">${escapeHtml(r.reportNo)} · ${escapeHtml(r.wasteType)}</div><p>${escapeHtml(r.description)}</p></div>${statusBadge(r.status)}</div></article>`).join('')+prior;
     notices.dataset.html=notices.innerHTML;noticeText.textContent='New assignment notification received.';
    }else if(first&&!reports.length){notices.innerHTML='<div class="empty-state">No new assignment notifications yet. When the admin assigns a task to your exact registered name, it will appear here.</div>';}
    reports.forEach(r=>seen.add(r.id));localStorage.setItem(seenKey,JSON.stringify([...seen]));count.textContent=String(newOnes.length);
    if(!reports.length)workerTasks.innerHTML='<div class="empty-state"><strong>No assigned tasks yet</strong>Ask the admin to assign a report to your exact registered name.</div>';
    else workerTasks.innerHTML=reports.map(r=>`<article class="admin-report" data-task-id="${escapeHtml(r.id)}"><div class="admin-report-head"><div><span class="report-number">${escapeHtml(r.reportNo)} · ${dateText(r.createdAt)}</span><h3>${escapeHtml(r.location)}</h3><div class="report-meta">${escapeHtml(r.wasteType)} · Priority: <strong>${escapeHtml(r.priority||'Normal')}</strong></div><p class="report-description">${escapeHtml(r.description)}</p>${r.photo?`<p class="report-meta"><strong>Before photo</strong></p><a href="${r.photo}" target="_blank" rel="noopener"><img class="report-photo" src="${r.photo}" alt="Waste before cleaning"></a>`:''}${r.gpsLocation?`<p class="report-meta">User GPS: ${Number(r.gpsLocation.latitude).toFixed(6)}, ${Number(r.gpsLocation.longitude).toFixed(6)}${r.gpsLocation.capturedAt?' · '+gpsCaptureText(r.gpsLocation.capturedAt):''}</p>`:''}${r.afterPhoto?`<p class="report-meta"><strong>After photo</strong></p><a href="${r.afterPhoto}" target="_blank" rel="noopener"><img class="report-photo" src="${r.afterPhoto}" alt="After cleaning"></a><p class="report-meta">Worker GPS: ${Number(r.completionGpsLocation.latitude).toFixed(6)}, ${Number(r.completionGpsLocation.longitude).toFixed(6)}${r.completionGpsLocation.capturedAt?' · '+gpsCaptureText(r.completionGpsLocation.capturedAt):''} · Review: ${escapeHtml(r.reviewStatus||'Pending')}</p>${r.userFeedback?`<p class="report-meta">User feedback: ${escapeHtml(r.userFeedback)}</p>`:''}`:''}</div><div>${statusBadge(r.status)}</div></div><div class="admin-report-controls"><label>Update status<select class="worker-status"><option ${r.status==='Assigned'?'selected':''} disabled>Assigned</option><option ${r.status==='In Progress'?'selected':''}>In Progress</option><option ${r.status==='Completed'?'selected':''}>Completed</option></select></label><button class="btn update-task" type="button" ${r.status==='Completed'?'disabled':''}>Save status</button></div>${r.status!=='Completed'?`<div class="completion-upload"><label>After-cleaning photo <input class="after-photo-input" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required></label><button class="btn submit-completion" type="button">Submit completion photo + GPS</button></div>`:''}${r.afterPhoto?`<p class="report-meta">Completion photo submitted · Review: ${escapeHtml(r.reviewStatus||'Awaiting user review')}</p><img class="report-photo" src="${r.afterPhoto}" alt="After cleaning">`:''}</article>`).join('');
    reports.forEach((report,index)=>{
      const details=workerTasks.children[index].querySelector('.admin-report-head > div');
      appendGpsPlaceName(details,report.gpsLocation);
      appendGpsPlaceName(details,report.completionGpsLocation);
    });
    first=false;
   }catch(err){workerTasks.innerHTML=`<div class="error-box">${escapeHtml(err.message)}<br><a href="worker-login.html">Sign in again</a></div>`;}
  }
  workerTasks.addEventListener('click',async e=>{
    const complete=e.target.closest('.submit-completion');
    const btn=e.target.closest('.update-task');
    const card=e.target.closest('[data-task-id]');
    if(!card)return;
    if(complete){
      const file=card.querySelector('.after-photo-input').files[0];
      if(!file){toast('Please select the after-cleaning photo.',true);return;}
      complete.disabled=true;complete.textContent='Getting GPS…';
      try{
        const gps=await getCurrentGPS();
        let placeName='';
        let placeLookupFailed=false;
        try{complete.textContent='Looking up place name…';placeName=await getPlaceName(gps);}
        catch(err){placeLookupFailed=true;console.warn('GPS place-name lookup failed:',err);}
        const fd=new FormData();
        fd.set('status','Completed');fd.set('afterPhoto',file);fd.set('latitude',gps.latitude);fd.set('longitude',gps.longitude);fd.set('accuracy',gps.accuracy);fd.set('capturedAt',gps.capturedAt);fd.set('placeName',placeName);
        await api('/worker/tasks/'+encodeURIComponent(card.dataset.taskId),{method:'PATCH',body:fd});
        toast(placeLookupFailed?'Completion submitted. GPS coordinates saved, but place-name lookup failed.':'Completion photo, GPS, and place name submitted.',placeLookupFailed);
        await loadWorkerTasks();
      }catch(err){toast(err.message,true);complete.disabled=false;complete.textContent='Submit completion photo + GPS';}
      return;
    }
    if(!btn)return;
    if(card.querySelector('.worker-status').value==='Completed'){card.querySelector('.submit-completion').click();return;}
    btn.disabled=true;btn.textContent='Saving…';
    try{await api('/worker/tasks/'+encodeURIComponent(card.dataset.taskId),{method:'PATCH',body:JSON.stringify({status:card.querySelector('.worker-status').value})});toast('Task status updated.');await loadWorkerTasks();}
    catch(err){toast(err.message,true);btn.disabled=false;btn.textContent='Save status';}
  });
  document.querySelector('#refreshWorker').addEventListener('click',loadWorkerTasks);loadWorkerTasks();setInterval(loadWorkerTasks,15000);
 }
}

const adminReports=document.querySelector('#adminReports');
if(adminReports){
  const user=requireUser();
  if(user){
    async function loadAdmin(){
      adminReports.innerHTML='<div class="loading">Loading reports…</div>';
      try{
        const [summary,userData,reportData]=await Promise.all([api('/admin/summary'),api('/admin/users'),api('/admin/reports')]);
        document.querySelector('#adminUsers').textContent=summary.users;
        document.querySelector('#adminTotal').textContent=summary.total;
        document.querySelector('#adminPending').textContent=summary.pending;
        document.querySelector('#adminCompleted').textContent=summary.completed;
        const usersTable=document.querySelector('#usersTable');
        usersTable.innerHTML=userData.users.length?userData.users.map(u=>`<tr><td><span class="user-name">${escapeHtml(u.name)}</span></td><td>${escapeHtml(u.email)}</td><td>${dateOnly(u.createdAt)}</td><td><span class="report-count">${u.reportCount}</span></td></tr>`).join(''):'<tr><td colspan="4">No registered users yet.</td></tr>';
        const filter=document.querySelector('#statusFilter').value;
        const reports=reportData.reports.filter(r=>filter==='All'||r.status===filter);
        if(!reports.length){adminReports.innerHTML='<div class="empty-state"><strong>No reports found</strong>There are no reports for this status.</div>';return;}
        adminReports.innerHTML=reports.map(r=>`<article class="admin-report" data-report-id="${r.id}"><div class="admin-report-head"><div><span class="report-number">${escapeHtml(r.reportNo)} · ${dateText(r.createdAt)}</span><h3>${escapeHtml(r.location)}</h3><div class="report-meta">Submitted by <strong>${escapeHtml(r.user.name)}</strong> (${escapeHtml(r.user.email)}) · ${escapeHtml(r.wasteType)}</div><p class="report-description">${escapeHtml(r.description)}</p>${r.photo?`<p class="report-meta"><strong>Before photo</strong></p><a href="${r.photo}" target="_blank" rel="noopener"><img class="report-photo" src="${r.photo}" alt="Waste before cleaning"></a>`:''}${r.gpsLocation?`<p class="report-meta">User GPS: ${Number(r.gpsLocation.latitude).toFixed(6)}, ${Number(r.gpsLocation.longitude).toFixed(6)}</p>`:''}${r.afterPhoto?`<p class="report-meta"><strong>After photo</strong></p><a href="${r.afterPhoto}" target="_blank" rel="noopener"><img class="report-photo" src="${r.afterPhoto}" alt="Waste after cleaning"></a><p class="report-meta">Worker GPS: ${Number(r.completionGpsLocation.latitude).toFixed(6)}, ${Number(r.completionGpsLocation.longitude).toFixed(6)} · Review: ${escapeHtml(r.reviewStatus||'Pending')}</p>${r.userFeedback?`<p class="report-meta">User feedback: ${escapeHtml(r.userFeedback)}</p>`:''}`:''}</div><div>${statusBadge(r.status)}</div></div><div class="admin-report-controls"><label>Assigned worker<input class="worker-input" maxlength="100" value="${escapeHtml(r.assignedWorker||'')}" placeholder="Worker / team name"></label><label>Status<select class="status-input">${['Pending','Assigned','In Progress','Completed','Rejected'].map(s=>`<option ${s===r.status?'selected':''}>${s}</option>`).join('')}</select></label><label>Priority<select class="priority-input">${['Low','Normal','High','Urgent'].map(s=>`<option ${s===r.priority?'selected':''}>${s}</option>`).join('')}</select></label><label style="grid-column:1/-1">Admin note<input class="note-input" maxlength="500" value="${escapeHtml(r.adminNote||'')}" placeholder="Optional update for the user"></label><button class="btn save-report" type="button">Save changes ✓</button></div></article>`).join('');
        reports.forEach((report,index)=>{
          const details=adminReports.children[index].querySelector('.admin-report-head > div');
          [report.gpsLocation,report.completionGpsLocation].forEach(gps=>{
            if(!gps)return;
            appendGpsPlaceName(details,gps);
            if(!gps.capturedAt)return;
            const meta=document.createElement('p');
            meta.className='report-meta';
            meta.textContent='GPS captured: '+gpsCaptureText(gps.capturedAt);
            details.append(meta);
          });
        });
      }catch(err){adminReports.innerHTML=`<div class="error-box">${escapeHtml(err.message)} <br><a href="login.html">Sign in again</a></div>`;}
    }
    adminReports.addEventListener('click',async e=>{
      const btn=e.target.closest('.save-report');if(!btn)return;
      const card=btn.closest('[data-report-id]');btn.disabled=true;btn.textContent='Saving…';
      try{
        await api('/admin/reports/'+encodeURIComponent(card.dataset.reportId),{method:'PATCH',body:JSON.stringify({assignedWorker:card.querySelector('.worker-input').value,status:card.querySelector('.status-input').value,priority:card.querySelector('.priority-input').value,adminNote:card.querySelector('.note-input').value})});
        toast('Report updated successfully.');await loadAdmin();
      }catch(err){toast(err.message,true);btn.disabled=false;btn.textContent='Save changes ✓';}
    });
    document.querySelector('#refreshAdmin').addEventListener('click',loadAdmin);
    document.querySelector('#statusFilter').addEventListener('change',loadAdmin);
    loadAdmin();
  }
}

// Redirect only when the current session matches this login module.
if(location.pathname.endsWith('login.html')&&getToken()&&getUser()){
  if(getUser().role===loginForm.dataset.loginModule){
    location.href=getUser().role==='admin'?'admin.html':(getUser().role==='worker'?'worker.html':'dashboard.html');
  }else{
    localStorage.removeItem(tokenKey);localStorage.removeItem(userKey);
  }
}
if(location.pathname.endsWith('register.html')&&getToken()&&getUser()){
  location.href=getUser().role==='admin'?'admin.html':(getUser().role==='worker'?'worker.html':'dashboard.html');
}
