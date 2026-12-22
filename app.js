const SUPABASE_URL = "https://vcvqtwpwlknpxyzfjyck.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_O1sAJWL-wkBxEE37rIeiXw_nb9RvYDM";
const BUCKET = "kretek-media";
const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
let currentUser = null, jobs = [], signupMode = false;
const $ = (id) => document.getElementById(id);
const fmtDate = (value) => new Date(value).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"});
const fmtDuration = (seconds) => { if(!seconds) return "—"; const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60); return h ? h+"j "+m+"m" : m+" menit"; };
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2800)}
function setAuthMessage(message,isError=false){$("authMessage").textContent=message;$("authMessage").style.color=isError?"#f18a8a":"#f0c58b"}
function showApp(user){currentUser=user;$("authView").classList.add("hidden");$("appView").classList.remove("hidden");$("userEmail").textContent=user.email;$("settingsEmail").textContent=user.email;$("userAvatar").textContent=(user.email||"K").slice(0,1).toUpperCase();loadJobs();loadDriveStatus()}
function showAuth(){$("appView").classList.add("hidden");$("authView").classList.remove("hidden")}
$("authToggle").addEventListener("click",()=>{signupMode=!signupMode;$("authSubmit").textContent=signupMode?"Buat Akun":"Masuk";$("authToggle").textContent=signupMode?"Sudah punya akun? Masuk":"Belum punya akun? Daftar";$("authPassword").autocomplete=signupMode?"new-password":"current-password";setAuthMessage("")});
$("authForm").addEventListener("submit",async(e)=>{e.preventDefault();const email=$("authEmail").value.trim(),password=$("authPassword").value;$("authSubmit").disabled=true;try{const result=signupMode?await client.auth.signUp({email,password}):await client.auth.signInWithPassword({email,password});if(result.error)throw result.error;if(signupMode&&!result.data.session){setAuthMessage("Akun dibuat. Periksa email untuk konfirmasi sebelum masuk.");}else if(result.data.user)showApp(result.data.user)}catch(err){setAuthMessage(err.message||"Tidak dapat memproses akun.",true)}finally{$("authSubmit").disabled=false}});
async function signOut(){await client.auth.signOut();currentUser=null;jobs=[];showAuth()}
$("signOut").onclick=signOut;$("settingsSignOut").onclick=signOut;
client.auth.onAuthStateChange((_event,session)=>{if(session?.user&&!currentUser)showApp(session.user);else if(!session?.user&&currentUser){currentUser=null;showAuth()}});
let queueRefreshTimer=null;
function navigate(page){document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id==="page-"+page));document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));const names={dashboard:"Dashboard",production:"Produksi",queue:"Antrean Produksi",finished:"Video Jadi",settings:"Pengaturan"};$("pageTitle").textContent=names[page];$("pageCrumb").textContent=names[page];if(queueRefreshTimer){clearInterval(queueRefreshTimer);queueRefreshTimer=null;}if(page!=="production")loadJobs();if(page==="queue"){refreshQueueSilently();queueRefreshTimer=setInterval(refreshQueueSilently,15000);}}
$("mainNav").addEventListener("click",e=>{const btn=e.target.closest("[data-page]");if(btn)navigate(btn.dataset.page)});
document.querySelectorAll("[data-goto]").forEach(btn=>btn.addEventListener("click",()=>navigate(btn.dataset.goto)));
async function loadJobs(){if(!currentUser)return;const {data,error}=await client.from("render_jobs").select("*").order("created_at",{ascending:false}).limit(100);if(error){console.error(error);return}jobs=data||[];renderJobs()}
async function refreshQueueSilently(){
  if(!currentUser||$("page-queue")?.classList.contains("active")!==true)return;
  const {data,error}=await client.from("render_jobs").select("*").order("created_at",{ascending:false}).limit(100);
  if(error){console.warn("Pembaruan antrean gagal:",error);return;}
  jobs=data||[];
  const nextRows=jobs.filter(j=>["queued","processing","failed"].includes(j.status)).map(j=>row(j,true)).join("")||'<tr><td colspan="5" class="empty">Antrean masih kosong.</td></tr>';
  const body=$("queueRows");
  if(body&&body.innerHTML!==nextRows)body.innerHTML=nextRows;
}
function statusLabel(status){return ({draft:"Draft",queued:"Menunggu",processing:"Diproses",completed:"Selesai",failed:"Gagal",cancelled:"Dibatalkan"})[status]||status}
function row(job,withProgress=false){return `<tr><td><b>${escapeHtml(job.title)}</b></td><td>${job.duration_hours} jam</td>${withProgress?`<td><div class="progress"><i style="width:${job.progress||0}%"></i></div><small>${job.progress||0}%</small></td>`:""}<td><span class="badge ${job.status}">${statusLabel(job.status)}</span></td><td>${fmtDate(job.created_at)}</td></tr>`}
function escapeHtml(s){return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function renderJobs(){const total=jobs.length,queue=jobs.filter(j=>["queued","processing"].includes(j.status)).length,done=jobs.filter(j=>j.status==="completed").length,failed=jobs.filter(j=>j.status==="failed").length;$("statTotal").textContent=total;$("statQueue").textContent=queue;$("statDone").textContent=done;$("statFailed").textContent=failed;
$("recentRows").innerHTML=jobs.slice(0,6).map(j=>row(j)).join("")||'<tr><td colspan="4" class="empty">Belum ada produksi. Mulai dari Produksi Baru.</td></tr>';
$("queueRows").innerHTML=jobs.filter(j=>["queued","processing","failed"].includes(j.status)).map(j=>row(j,true)).join("")||'<tr><td colspan="5" class="empty">Antrean masih kosong.</td></tr>';
const finished=jobs.filter(j=>j.status==="completed");const cards=await Promise.all(finished.map(async j=>{let url="",thumb="";if(j.output_path?.startsWith("gdrive:"))url="https://drive.google.com/file/d/"+encodeURIComponent(j.output_path.slice(7))+"/view";else if(j.output_path){const {data}=await client.storage.from(BUCKET).createSignedUrl(j.output_path,3600);url=data?.signedUrl||"";}if(j.thumbnail_path?.startsWith("gdrive:"))thumb="https://drive.google.com/thumbnail?id="+encodeURIComponent(j.thumbnail_path.slice(7))+"&sz=w1000";else if(j.thumbnail_path){const {data}=await client.storage.from(BUCKET).createSignedUrl(j.thumbnail_path,3600);thumb=data?.signedUrl||"";}const date=fmtDate(j.completed_at||j.updated_at||j.created_at);return `<article class="finished-card"><div class="finished-cover">${thumb?`<img src="${thumb}" alt="Thumbnail ${escapeHtml(j.title)}" loading="lazy">`:'<div class="finished-cover-placeholder"><span>▶</span><small>KRETEK STUDIO</small></div>'}<span class="finished-state"><i></i> SELESAI</span><span class="finished-duration">${j.duration_hours} JAM</span></div><div class="finished-info"><div class="eyebrow">VIDEO INSTRUMENTAL</div><h3>${escapeHtml(j.title)}</h3><div class="finished-meta"><span>◷ ${j.duration_hours} jam</span><span>▦ ${date}</span></div><div class="finished-actions">${url?`<a class="finished-open" href="${url}" target="_blank" rel="noopener"><span>▶</span> Buka video <b>↗</b></a>`:'<span class="finished-unavailable">Link video belum tersedia</span>'}</div></div></article>` }));$("finishedGrid").innerHTML=cards.join("")||'<div class="empty-card"><div class="empty-visual">▶</div><b>Belum ada video jadi</b><p>Video yang selesai dirender akan tersimpan dan tampil di sini.</p></div>'const SUPABASE_URL = "https://vcvqtwpwlknpxyzfjyck.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_O1sAJWL-wkBxEE37rIeiXw_nb9RvYDM";
const BUCKET = "kretek-media";
const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
let currentUser = null, jobs = [], signupMode = false;
const $ = (id) => document.getElementById(id);
const fmtDate = (value) => new Date(value).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"});
const fmtDuration = (seconds) => { if(!seconds) return "—"; const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60); return h ? h+"j "+m+"m" : m+" menit"; };
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2800)}
function setAuthMessage(message,isError=false){$("authMessage").textContent=message;$("authMessage").style.color=isError?"#f18a8a":"#f0c58b"}
function showApp(user){currentUser=user;$("authView").classList.add("hidden");$("appView").classList.remove("hidden");$("userEmail").textContent=user.email;$("settingsEmail").textContent=user.email;$("userAvatar").textContent=(user.email||"K").slice(0,1).toUpperCase();loadJobs();loadDriveStatus()}
function showAuth(){$("appView").classList.add("hidden");$("authView").classList.remove("hidden")}
$("authToggle").addEventListener("click",()=>{signupMode=!signupMode;$("authSubmit").textContent=signupMode?"Buat Akun":"Masuk";$("authToggle").textContent=signupMode?"Sudah punya akun? Masuk":"Belum punya akun? Daftar";$("authPassword").autocomplete=signupMode?"new-password":"current-password";setAuthMessage("")});
$("authForm").addEventListener("submit",async(e)=>{e.preventDefault();const email=$("authEmail").value.trim(),password=$("authPassword").value;$("authSubmit").disabled=true;try{const result=signupMode?await client.auth.signUp({email,password}):await client.auth.signInWithPassword({email,password});if(result.error)throw result.error;if(signupMode&&!result.data.session){setAuthMessage("Akun dibuat. Periksa email untuk konfirmasi sebelum masuk.");}else if(result.data.user)showApp(result.data.user)}catch(err){setAuthMessage(err.message||"Tidak dapat memproses akun.",true)}finally{$("authSubmit").disabled=false}});
async function signOut(){await client.auth.signOut();currentUser=null;jobs=[];showAuth()}
$("signOut").onclick=signOut;$("settingsSignOut").onclick=signOut;
client.auth.onAuthStateChange((_event,session)=>{if(session?.user&&!currentUser)showApp(session.user);else if(!session?.user&&currentUser){currentUser=null;showAuth()}});
let queueRefreshTimer=null;
function navigate(page){document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id==="page-"+page));document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));const names={dashboard:"Dashboard",production:"Produksi",queue:"Antrean Produksi",finished:"Video Jadi",settings:"Pengaturan"};$("pageTitle").textContent=names[page];$("pageCrumb").textContent=names[page];if(queueRefreshTimer){clearInterval(queueRefreshTimer);queueRefreshTimer=null;}if(page!=="production")loadJobs();if(page==="queue"){refreshQueueSilently();queueRefreshTimer=setInterval(refreshQueueSilently,15000);}}
$("mainNav").addEventListener("click",e=>{const btn=e.target.closest("[data-page]");if(btn)navigate(btn.dataset.page)});
document.querySelectorAll("[data-goto]").forEach(btn=>btn.addEventListener("click",()=>navigate(btn.dataset.goto)));
async function loadJobs(){if(!currentUser)return;const {data,error}=await client.from("render_jobs").select("*").order("created_at",{ascending:false}).limit(100);if(error){console.error(error);return}jobs=data||[];renderJobs()}
async function refreshQueueSilently(){
  if(!currentUser||$("page-queue")?.classList.contains("active")!==true)return;
  const {data,error}=await client.from("render_jobs").select("*").order("created_at",{ascending:false}).limit(100);
  if(error){console.warn("Pembaruan antrean gagal:",error);return;}
  jobs=data||[];
  const nextRows=jobs.filter(j=>["queued","processing","failed"].includes(j.status)).map(j=>row(j,true)).join("")||'<tr><td colspan="5" class="empty">Antrean masih kosong.</td></tr>';
  const body=$("queueRows");
  if(body&&body.innerHTML!==nextRows)body.innerHTML=nextRows;
}
function statusLabel(status){return ({draft:"Draft",queued:"Menunggu",processing:"Diproses",completed:"Selesai",failed:"Gagal",cancelled:"Dibatalkan"})[status]||status}
function row(job,withProgress=false){return `<tr><td><b>${escapeHtml(job.title)}</b></td><td>${job.duration_hours} jam</td>${withProgress?`<td><div class="progress"><i style="width:${job.progress||0}%"></i></div><small>${job.progress||0}%</small></td>`:""}<td><span class="badge ${job.status}">${statusLabel(job.status)}</span></td><td>${fmtDate(job.created_at)}</td></tr>`}
function escapeHtml(s){return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function renderJobs(){const total=jobs.length,queue=jobs.filter(j=>["queued","processing"].includes(j.status)).length,done=jobs.filter(j=>j.status==="completed").length,failed=jobs.filter(j=>j.status==="failed").length;$("statTotal").textContent=total;$("statQueue").textContent=queue;$("statDone").textContent=done;$("statFailed").textContent=failed;
$("recentRows").innerHTML=jobs.slice(0,6).map(j=>row(j)).join("")||'<tr><td colspan="4" class="empty">Belum ada produksi. Mulai dari Produksi Baru.</td></tr>';
$("queueRows").innerHTML=jobs.filter(j=>["queued","processing","failed"].includes(j.status)).map(j=>row(j,true)).join("")||'<tr><td colspan="5" class="empty">Antrean masih kosong.</td></tr>';
const finished=jobs.filter(j=>j.status==="completed");const cards=await Promise.all(finished.map(async j=>{let url="";if(j.output_path?.startsWith("gdrive:"))url="https://drive.google.com/file/d/"+encodeURIComponent(j.output_path.slice(7))+"/view";else if(j.output_path){const {data}=await client.storage.from(BUCKET).createSignedUrl(j.output_path,3600);url=data?.signedUrl||"";}return `<article class="form-panel"><div class="eyebrow">VIDEO SELESAI</div><h3>${escapeHtml(j.title)}</h3><p class="muted">${j.duration_hours} jam · ${fmtDate(j.completed_at||j.updated_at)}</p>${url?`<a class="ghost" href="${url}" target="_blank" rel="noopener">Buka / Unduh video →</a>`:"<span class='muted'>Link video belum tersedia.</span>"}</article>`}));$("finishedGrid").innerHTML=cards.join("")||'<div class="empty-card">Belum ada video selesai.</div>'}
for(let i=1;i<=5;i++)$("audioFile"+i).addEventListener("change",()=>{const f=$("audioFile"+i).files[0];if(f)$("audioMeta"+i).textContent=f.name+" · "+(f.size/1048576).toFixed(1)+" MB"});for(const [id,input,format] of [["thumbFile","thumbMeta",f=>f.name],["videoFile","videoMeta",f=>f.name+" · "+(f.size/1048576).toFixed(1)+" MB"]])$(id).addEventListener("change",()=>{const f=$(id).files[0];if(f)$(input).textContent=format(f)});
function getMediaDuration(file){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),media=document.createElement(file.type.startsWith("audio")?"audio":"video");media.preload="metadata";media.onloadedmetadata=()=>{URL.revokeObjectURL(url);resolve(media.duration)};media.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Metadata file tidak dapat dibaca."))};media.src=url})}
async function uploadFile(file,kind,label){
  const folderKey=kind==="audio"?"audio":kind==="thumbnail"?"thumbnail":"background";
  const session=await driveApi("/api/google-drive/upload-session","POST",{name:file.name,mimeType:file.type||"application/octet-stream",folderKey});
  if(!session.uploadUrl)throw new Error("Alamat upload Google Drive tidak diterima untuk "+file.name+".");
  const {data:{session:authSession}}=await client.auth.getSession();
  if(!authSession)throw new Error("Sesi login berakhir. Silakan masuk kembali.");
  const chunkSize=4*1024*1024;
  return new Promise((resolve,reject)=>{
    let offset=0;
    const sendChunk=()=>{
      const end=Math.min(offset+chunkSize,file.size)-1;
      const blob=file.slice(offset,end+1);
      const xhr=new XMLHttpRequest();
      xhr.open("PUT","/api/google-drive/upload-chunk");
      xhr.timeout=180000;
      xhr.setRequestHeader("Authorization","Bearer "+authSession.access_token);
      xhr.setRequestHeader("X-Drive-Upload-Url",session.uploadUrl);
      xhr.setRequestHeader("X-File-Mime",file.type||"application/octet-stream");
      xhr.setRequestHeader("Content-Range","bytes "+offset+"-"+end+"/"+file.size);
      xhr.setRequestHeader("Content-Type","application/octet-stream");
      xhr.upload.onprogress=(event)=>{
        if(event.lengthComputable){
          const pct=Math.floor((offset+event.loaded)/file.size*100);
          $("productionMessage").textContent="Mengunggah "+label+" ke Google Drive... "+pct+"%";
        }
      };
      xhr.onerror=()=>reject(new Error("Koneksi ke server Kretek terputus saat mengunggah "+file.name+"."));
      xhr.ontimeout=()=>reject(new Error("Server membutuhkan waktu lebih dari 3 menit untuk menerima bagian file "+file.name+"."));
      xhr.onabort=()=>reject(new Error("Upload "+file.name+" dibatalkan."));
      xhr.onload=()=>{
        let result={};try{result=JSON.parse(xhr.responseText)}catch{}
        if(xhr.status<200||xhr.status>=300){reject(new Error(result.error||"Server gagal mengunggah "+file.name+" (HTTP "+xhr.status+")."));return;}
        if(result.complete&&result.file?.id){resolve("gdrive:"+result.file.id);return;}
        offset=end+1;
        if(offset<file.size){sendChunk();return;}
        reject(new Error("Google Drive belum mengonfirmasi file "+file.name+"."));
      };
      xhr.send(blob);
    };
    if(file.size===0){reject(new Error("File "+file.name+" kosong."));return;}
    sendChunk();
  });
}
$("productionForm").addEventListener("submit",async(e)=>{e.preventDefault();if(!currentUser)return;const audios=Array.from({length:5},(_,i)=>$("audioFile"+(i+1)).files[0]).filter(Boolean),thumb=$("thumbFile").files[0],video=$("videoFile").files[0],duration=Number(document.querySelector('input[name="duration"]:checked').value),button=$("createJob"),message=$("productionMessage");if(!audios.length||!thumb||!video){message.textContent="Pilih minimal satu file musik, thumbnail, dan video latar.";return}const allowedAudioExtensions=["mp3","m4a","aac","wav","flac","ogg","opus","webm"];if(audios.some(f=>{const ext=f.name.toLowerCase().split(".").pop();return !f.type.startsWith("audio/")&&!allowedAudioExtensions.includes(ext)})){message.textContent="Pilih file musik dengan format audio yang didukung.";return}if(!video.type.startsWith("video/")){message.textContent="File latar harus berupa video.";return}button.disabled=true;button.textContent="Memeriksa dan mengunggah...";message.textContent="Memeriksa file musik dan durasi klip latar...";
try{const [audioDurations,videoSeconds]=await Promise.all([Promise.all(audios.map(getMediaDuration)),getMediaDuration(video)]);const audioSeconds=audioDurations.reduce((sum,n)=>sum+n,0);if(videoSeconds<6||videoSeconds>11)throw new Error("Durasi klip latar harus sekitar 6–11 detik.");const targetSeconds=duration*3600;message.textContent="Menyiapkan folder Google Drive...";await driveApi("/api/google-drive/folders","POST");message.textContent="Mengunggah "+audios.length+" file musik dan bahan video ke Google Drive...";
const audioPaths=[];for(let i=0;i<audios.length;i++){audioPaths.push(await uploadFile(audios[i],"audio","musik "+(i+1)+" dari "+audios.length));}const thumbPath=await uploadFile(thumb,"thumbnail","thumbnail");const videoPath=await uploadFile(video,"background","video latar");message.textContent="Semua bahan berhasil dikonfirmasi Google Drive. Menyimpan pekerjaan ke antrean...";const title=$("projectTitle").value.trim()||audios[0].name.replace(/\.[^.]+$/,"");const {data:createdJob,error}=await client.from("render_jobs").insert({user_id:currentUser.id,title,audio_path:JSON.stringify(audioPaths),thumbnail_path:thumbPath,background_path:videoPath,duration_hours:duration,audio_duration_seconds:Math.round(audioSeconds),status:"queued"}).select("id").single();if(error)throw error;message.textContent="Pekerjaan tersimpan. Memanggil mesin render...";const {data:{session:triggerSession}}=await client.auth.getSession();const triggerResponse=await fetch("/api/trigger-render",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+triggerSession.access_token},body:JSON.stringify({jobId:createdJob.id})});const triggerResult=await triggerResponse.json().catch(()=>({}));if(!triggerResponse.ok)throw new Error("Pekerjaan sudah masuk antrean, tetapi mesin render gagal dipanggil: "+(triggerResult.error||"Periksa konfigurasi pemicu GitHub Actions."));message.textContent=audios.length+" file musik tersimpan. Mesin render langsung dipanggil.";toast("Produksi masuk antrean dan mesin render dipanggil");$("productionForm").reset();for(let i=1;i<=5;i++)$("audioMeta"+i).textContent=i===1?"Pilih file musik utama":"Tambahkan file musik (opsional)";$("thumbMeta").textContent="JPG, PNG atau WEBP";$("videoMeta").textContent="Klip pendek 6–11 detik, MP4 disarankan";await loadJobs();navigate("queue")}catch(err){message.textContent=err.message||"Gagal membuat proyek.";message.style.color="#f18a8a"}finally{button.disabled=false;button.innerHTML='Tambahkan ke Antrean <span>→</span>'}});
(async()=>{const {data}=await client.auth.getSession();if(data.session?.user)showApp(data.session.user);else showAuth()})();


async function driveApi(path,method="GET",body=null){
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw new Error("Sesi login berakhir. Silakan masuk kembali.");
  const headers={Authorization:"Bearer "+session.access_token};if(body!==null)headers["Content-Type"]="application/json";const response=await fetch(path,{method,headers,body:body===null?undefined:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"Permintaan Google Drive gagal.");
  return data;
}
async function loadDriveStatus(){
  if(!currentUser)return;
  const title=$("driveStatusTitle"),detail=$("driveStatusDetail"),connect=$("connectGoogleDrive"),disconnect=$("disconnectGoogleDrive"),prepare=$("prepareDriveFolders"),message=$("driveMessage");
  if(!title)return;
  try{
    const status=await driveApi("/api/google-drive/status");
    if(status.connected){
      title.textContent="Google Drive terhubung";
      detail.textContent=status.email||"Akun Google tersambung";
      connect.textContent="Hubungkan ulang Google Drive";
      disconnect.style.display="inline-block";prepare.style.display="inline-block";
    }else{
      title.textContent="Belum terhubung";
      detail.textContent="Hubungkan akun Google Drive pribadi Anda.";
      connect.textContent="Hubungkan Google Drive";
      disconnect.style.display="none";prepare.style.display="none";
    }
    message.textContent="";
  }catch(error){
    title.textContent="Menunggu konfigurasi";
    detail.textContent=error.message;
    connect.textContent="Hubungkan Google Drive";
    disconnect.style.display="none";
  }
}
$("prepareDriveFolders").addEventListener("click",async()=>{
  const button=$("prepareDriveFolders"),message=$("driveMessage");
  button.disabled=true;button.textContent="Menyiapkan folder...";
  try{
    const result=await driveApi("/api/google-drive/folders","POST");
    const names=["Kretek","Audio","Thumbnail","Video Latar","Video Jadi"];
    message.textContent="Folder Google Drive siap: "+names.join(", ")+".";
    toast("Folder Kretek berhasil disiapkan");
  }catch(error){message.textContent=error.message||"Gagal membuat folder Google Drive.";}
  finally{button.disabled=false;button.textContent="Siapkan folder Kretek";}
});
$("connectGoogleDrive").addEventListener("click",async()=>{
  const button=$("connectGoogleDrive"),message=$("driveMessage");
  button.disabled=true;button.textContent="Menghubungkan...";
  try{const result=await driveApi("/api/google-drive/start","POST");if(!result.authUrl)throw new Error("Alamat otorisasi Google tidak diterima.");window.location.href=result.authUrl;}
  catch(error){message.textContent=error.message;button.disabled=false;button.textContent="Hubungkan Google Drive";}
});
$("disconnectGoogleDrive").addEventListener("click",async()=>{
  if(!confirm("Putuskan koneksi Google Drive dari Kretek?"))return;
  const button=$("disconnectGoogleDrive"),message=$("driveMessage");
  button.disabled=true;
  try{await driveApi("/api/google-drive/disconnect","POST");toast("Koneksi Google Drive diputuskan");await loadDriveStatus();}
  catch(error){message.textContent=error.message;}
  finally{button.disabled=false;}
});
