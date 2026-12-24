const SUPABASE_URL = "https://vcvqtwpwlknpxyzfjyck.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_O1sAJWL-wkBxEE37rIeiXw_nb9RvYDM";
const BUCKET = "kretek-media";
const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
let currentUser = null, jobs = [], signupMode = false, youtubeInstruments = {};
const $ = (id) => document.getElementById(id);
const fmtDate = (value) => new Date(value).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"});
const fmtDuration = (seconds) => { if(!seconds) return "—"; const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60); return h ? h+"j "+m+"m" : m+" menit"; };
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2800)}
function setAuthMessage(message,isError=false){$("authMessage").textContent=message;$("authMessage").style.color=isError?"#f18a8a":"#f0c58b"}
function showApp(user){currentUser=user;$("authView").classList.add("hidden");$("appView").classList.remove("hidden");$("userEmail").textContent=user.email;$("settingsEmail").textContent=user.email;$("userAvatar").textContent=(user.email||"K").slice(0,1).toUpperCase();loadJobs();loadDriveStatus();loadYoutubeStatus();loadRailwayUsage()}
function showAuth(){$("appView").classList.add("hidden");$("authView").classList.remove("hidden")}
$("authToggle").addEventListener("click",()=>{signupMode=!signupMode;$("authSubmit").textContent=signupMode?"Buat Akun":"Masuk";$("authToggle").textContent=signupMode?"Sudah punya akun? Masuk":"Belum punya akun? Daftar";$("authPassword").autocomplete=signupMode?"new-password":"current-password";setAuthMessage("")});
$("authForm").addEventListener("submit",async(e)=>{e.preventDefault();const email=$("authEmail").value.trim(),password=$("authPassword").value;$("authSubmit").disabled=true;try{const result=signupMode?await client.auth.signUp({email,password}):await client.auth.signInWithPassword({email,password});if(result.error)throw result.error;if(signupMode&&!result.data.session){setAuthMessage("Akun dibuat. Periksa email untuk konfirmasi sebelum masuk.");}else if(result.data.user)showApp(result.data.user)}catch(err){setAuthMessage(err.message||"Tidak dapat memproses akun.",true)}finally{$("authSubmit").disabled=false}});
async function signOut(){await client.auth.signOut();currentUser=null;jobs=[];showAuth()}
$("signOut").onclick=signOut;$("settingsSignOut").onclick=signOut;
async function loadRailwayUsage(){
  const status=$("railwayUsageStatus"),refresh=$("railwayRefresh");
  if(!currentUser||!status)return;
  if(refresh)refresh.disabled=true;
  status.textContent="Mengambil data Railway…";
  try{
    const {data:{session}}=await client.auth.getSession();
    if(!session?.access_token)throw new Error("Sesi login tidak tersedia.");
    const response=await fetch("/api/youtube?action=railway-usage",{headers:{Authorization:"Bearer "+session.access_token}});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||"Data Railway belum dapat dimuat.");
    $("railwayCredit").textContent=data.creditBalance!=null?"$"+Number(data.creditBalance).toFixed(2):"—";
    $("railwayBill").textContent=data.currentBill!=null?"$"+Number(data.currentBill).toFixed(2):"—";
    $("railwayWorkerCost").textContent=data.workerCost!=null?"$"+Number(data.workerCost).toFixed(3):"—";
    $("railwayResources").textContent=(data.cpu!=null?Number(data.cpu).toFixed(2)+" core":"—")+" / "+(data.memory!=null?Number(data.memory).toFixed(2)+" GB":"—");
    $("railwayWorkerCostNote").textContent=data.workerCostNote||"Biaya worker belum tersedia dari API Railway.";
    $("railwayCreditNote").textContent=data.creditNote||"Saldo belum diberikan oleh API.";
    $("railwayBillNote").textContent=data.billNote||"Tagihan belum diberikan oleh API.";
    $("railwayResourcesNote").textContent=data.resourceNote||"Pemakaian resource worker";
    status.textContent=data.message||"Data Railway berhasil diperbarui.";
    $("railwayUpdatedAt").textContent=data.updatedAt?"Diperbarui "+new Date(data.updatedAt).toLocaleString("id-ID"):"";
  }catch(error){
    $("railwayCredit").textContent="—";$("railwayBill").textContent="—";$("railwayWorkerCost").textContent="—";$("railwayResources").textContent="—";
    $("railwayCreditNote").textContent="Saldo tidak ditampilkan jika belum terverifikasi.";
    $("railwayBillNote").textContent="Menunggu koneksi API Railway.";
    status.textContent=error.message||"Data Railway belum tersedia.";
    $("railwayUpdatedAt").textContent="";
  }finally{if(refresh)refresh.disabled=false;}
}
$("railwayRefresh")?.addEventListener("click",loadRailwayUsage);

client.auth.onAuthStateChange((_event,session)=>{if(session?.user&&!currentUser)showApp(session.user);else if(!session?.user&&currentUser){currentUser=null;showAuth()}});
let queueRefreshTimer=null;
function navigate(page){document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id==="page-"+page));document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));const names={dashboard:"Dashboard",production:"Produksi",queue:"Antrean Produksi",finished:"Video Jadi",settings:"Pengaturan"};$("pageTitle").textContent=names[page];$("pageCrumb").textContent=names[page];if(queueRefreshTimer){clearInterval(queueRefreshTimer);queueRefreshTimer=null;}if(page!=="production")loadJobs();if(page==="queue"){refreshQueueSilently();queueRefreshTimer=setInterval(refreshQueueSilently,15000);}}
$("mainNav").addEventListener("click",e=>{const btn=e.target.closest("[data-page]");if(btn)navigate(btn.dataset.page)});
document.querySelectorAll("[data-goto]").forEach(btn=>btn.addEventListener("click",()=>navigate(btn.dataset.goto)));
async function loadJobs(){if(!currentUser)return;const {data,error}=await client.from("render_jobs").select("*").order("created_at",{ascending:false}).limit(100);if(error){console.error(error);return}jobs=data||[];await loadYoutubeInstruments();renderJobs()}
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
let finishedThumbnailUrls=[];
async function loadFinishedThumbnail(job,accessToken){
  if(!job.thumbnail_path)return "";
  if(job.thumbnail_path.startsWith("gdrive:")){
    try{
      const response=await fetch("/api/google-drive/thumbnail?id="+encodeURIComponent(job.thumbnail_path.slice(7)),{headers:{Authorization:"Bearer "+accessToken}});
      if(!response.ok)throw new Error("HTTP "+response.status);
      const blob=await response.blob();
      if(!blob.type.startsWith("image/"))throw new Error("File thumbnail bukan gambar.");
      const objectUrl=URL.createObjectURL(blob);finishedThumbnailUrls.push(objectUrl);return objectUrl;
    }catch(error){console.warn("Thumbnail Google Drive tidak dapat dimuat:",job.title,error);return "";}
  }
  const {data,error}=await client.storage.from(BUCKET).createSignedUrl(job.thumbnail_path,3600);
  if(error)console.warn("Thumbnail storage tidak dapat dimuat:",error.message);
  return data?.signedUrl||"";
}
function renderJobs(){
  const total=jobs.length,queue=jobs.filter(j=>["queued","processing"].includes(j.status)).length,done=jobs.filter(j=>j.status==="completed").length,failed=jobs.filter(j=>j.status==="failed").length;
  $("statTotal").textContent=total;$("statQueue").textContent=queue;$("statDone").textContent=done;$("statFailed").textContent=failed;
  $("recentRows").innerHTML=jobs.slice(0,6).map(j=>row(j)).join("")||'<tr><td colspan="4" class="empty">Belum ada produksi. Mulai dari Produksi Baru.</td></tr>';
  $("queueRows").innerHTML=jobs.filter(j=>["queued","processing","failed"].includes(j.status)).map(j=>row(j,true)).join("")||'<tr><td colspan="5" class="empty">Antrean masih kosong.</td></tr>';
  finishedThumbnailUrls.forEach(url=>URL.revokeObjectURL(url));finishedThumbnailUrls=[];
  const finished=jobs.filter(j=>j.status==="completed");
  const finishedCount=$("finishedCount");if(finishedCount)finishedCount.textContent=String(finished.length);
  const grid=$("finishedGrid");
  if(!grid)return;
  const list=$("finishedList");
  if(!finished.length){
    list.innerHTML='<div class="empty-card"><div class="empty-visual">▶</div><b>Belum ada video jadi</b><p>Video yang sudah selesai diproduksi akan muncul di sini.</p></div>';
    $("youtubeEditorEmpty").classList.remove("hidden");$("youtubeEditorContent").classList.add("hidden");
    activeYoutubeJobId=null;
    return;
  }
  if(activeYoutubeJobId&&!finished.some(j=>j.id===activeYoutubeJobId))activeYoutubeJobId=null;
  list.innerHTML=finished.map(j=>{
    const date=fmtDate(j.completed_at||j.updated_at||j.created_at);
    const instrument=youtubeInstruments[j.id];
    const state=instrument?.status==="scheduled"?"Terjadwal":instrument?.status==="published"?"Sudah diunggah ke YouTube":instrument?.status==="uploading"?"Sedang diunggah":instrument?"Draf tersimpan":"Belum ada detail YouTube";
    return `<article class="finished-library-row ${j.id===activeYoutubeJobId?"active":""}" data-finished-id="${escapeHtml(j.id)}">
      <div class="finished-library-thumb"><span>▶</span></div>
      <div class="finished-library-copy"><b>${escapeHtml(j.title)}</b><small>${j.duration_hours} jam · ${date}</small><small class="finished-library-status">${state}</small></div>
      <div class="finished-library-actions">
        <button type="button" class="finished-select-btn" data-youtube-job="${escapeHtml(j.id)}">Edit Instrumen YT</button>
        <button type="button" class="finished-delete-btn" data-delete-finished="${escapeHtml(j.id)}">🗑 Hapus Video &amp; Semua File</button>
      </div>
    </article>`;
  }).join("");
  (async()=>{
    let accessToken="";
    try{const result=await client.auth.getSession();accessToken=result?.data?.session?.access_token||"";}catch(error){console.warn("Sesi untuk thumbnail belum tersedia:",error);}
    await Promise.all(finished.map(async j=>{
      try{
        const thumb=await loadFinishedThumbnail(j,accessToken);
        if(!thumb)return;
        const cover=document.querySelector('[data-finished-id="'+j.id+'"] .finished-library-thumb');
        if(cover){const img=document.createElement("img");img.src=thumb;img.alt="Thumbnail "+j.title;img.loading="lazy";cover.replaceChildren(img);}
      }catch(error){console.warn("Tidak dapat memuat thumbnail video jadi:",j.title,error);}
    }));
  })();
}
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



// Koneksi YouTube memakai tabel, token, dan OAuth callback tersendiri dari Google Drive.
async function youtubeApi(path,method="GET",body=null){
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw new Error("Sesi login berakhir. Silakan masuk kembali.");
  const headers={Authorization:"Bearer "+session.access_token};
  if(body!==null)headers["Content-Type"]="application/json";
  const response=await fetch(path,{method,headers,body:body===null?undefined:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"Permintaan YouTube gagal.");
  return data;
}
async function loadYoutubeStatus(){
  if(!currentUser)return;
  showYoutubeCallbackMessage();
  const title=$("youtubeStatusTitle"),detail=$("youtubeStatusDetail"),connect=$("connectYoutube"),disconnect=$("disconnectYoutube");
  if(!title)return;
  try{
    const status=await youtubeApi("/api/youtube?action=status");
    if(status.connected){
      title.textContent="YouTube connected";
      detail.textContent=(status.channelTitle||"Channel YouTube")+(status.email?" · "+status.email:"");
      connect.textContent="Hubungkan ulang YouTube";
      disconnect.style.display="inline-block";
    }else{
      title.textContent="Belum terhubung";
      detail.textContent="Hubungkan channel YouTube untuk mengunggah video jadi.";
      connect.textContent="Hubungkan YouTube";
      disconnect.style.display="none";
    }
    $("youtubeMessage").textContent="";
  }catch(error){
    title.textContent="Menunggu konfigurasi";
    detail.textContent=error.message;
    connect.textContent="Hubungkan YouTube";
    disconnect.style.display="none";
  }
}
$("connectYoutube").addEventListener("click",async()=>{
  const button=$("connectYoutube"),message=$("youtubeMessage");
  button.disabled=true;button.textContent="Menghubungkan...";
  try{const result=await youtubeApi("/api/youtube?action=start","POST",{});if(!result.authUrl)throw new Error("Alamat otorisasi YouTube tidak diterima.");window.location.href=result.authUrl;}
  catch(error){message.textContent=error.message;button.disabled=false;button.textContent="Hubungkan YouTube";}
});
$("disconnectYoutube").addEventListener("click",async()=>{
  if(!confirm("Putuskan koneksi YouTube dari Kretek? Koneksi Google Drive tetap aktif."))return;
  const button=$("disconnectYoutube"),message=$("youtubeMessage");button.disabled=true;
  try{await youtubeApi("/api/youtube?action=disconnect","POST",{});toast("Koneksi YouTube diputuskan. Google Drive tetap terhubung.");await loadYoutubeStatus();}
  catch(error){message.textContent=error.message;}
  finally{button.disabled=false;}
});
async function loadYoutubeInstruments(){
  if(!currentUser)return;
  const {data,error}=await client.from("youtube_instruments").select("*").eq("user_id",currentUser.id);
  if(error){console.warn("Instrumen YouTube belum dapat dimuat:",error.message);youtubeInstruments={};return;}
  youtubeInstruments=Object.fromEntries((data||[]).map(item=>[item.job_id,item]));
}
async function convertYoutubeThumbnail(file){
  if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw new Error("Thumbnail harus JPG, PNG, atau WEBP.");
  const image=new Image(),url=URL.createObjectURL(file);
  try{
    await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error("Gambar thumbnail tidak dapat dibaca."));image.src=url;});
    const canvas=document.createElement("canvas");canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    const ctx=canvas.getContext("2d");ctx.drawImage(image,0,0);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.92));
    if(!blob)throw new Error("Thumbnail gagal diproses.");
    if(blob.size>2*1024*1024)throw new Error("Ukuran thumbnail YouTube maksimal 2 MB.");
    return new File([blob],file.name.replace(/\.[^.]+$/,"")+".jpg",{type:"image/jpeg"});
  }finally{URL.revokeObjectURL(url);}
}
let activeYoutubeJobId=null, youtubeThumbnailPath="";
const DEFAULT_YOUTUBE_TAGS="instrumental music, relaxing instrumental music, peaceful instrumental music, beautiful instrumental music, emotional instrumental music, melodic instrumental music, soft instrumental music, soothing instrumental music, calm instrumental music, instrumental melody, instrumental song, instrumental composition, piano instrumental, acoustic instrumental, cinematic instrumental, ambient instrumental music, chill instrumental, easy listening instrumental, orchestral instrumental";
function normalizeYoutubeTags(raw){const tags=[...new Set(String(raw||"").split(",").map(tag=>tag.trim()).filter(Boolean))];const result=[];for(const tag of tags){if([...result,tag].join(", ").length>500)continue;result.push(tag);}return result;}
function isIndonesianYoutubeDescription(value){
  return /\\b(nikmati|musik|dengarkan|silakan|terima kasih|anda|kalian|video ini|dalam video|semoga|jangan lupa|berlangganan|komentar di bawah)\\b/i.test(String(value||""));
}
function defaultYoutubeDescription(job){
  return "Welcome! In this video, you’ll enjoy a collection of instrumental music featuring beautiful melodies and carefully arranged sounds. Whether you love peaceful tunes, emotional melodies, or relaxing instrumental compositions, this music is here for you to enjoy.\\n\\n🎧 Listen, relax, and enjoy the music.\\n\\nIf you enjoy this video, please support the channel:\\n👍 LIKE this video to show your support.\\n🔔 SUBSCRIBE and turn on notifications so you don’t miss new instrumental music.\\n💬 COMMENT below and tell us what you think, or share what kind of instrumental music you would like to hear next.\\n\\nThank you for listening and being part of this channel!\\n\\nTrack: "+(job.title||"Instrumental Music");
}
function updateYoutubeTagsCount(){const input=$("youtubeVideoTags"),counter=$("youtubeTagsCount");if(input&&counter)counter.textContent=input.value.length+"/500 karakter";}
$("youtubeVideoTags").addEventListener("input",updateYoutubeTagsCount);
function toLocalDateTime(value){
  const date=value?new Date(value):new Date(Date.now()+24*60*60*1000);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
async function openYoutubeEditor(jobId){
  const job=jobs.find(item=>item.id===jobId);
  if(!job)return;
  if($("youtubeStatusTitle").textContent!=="YouTube connected"){
    toast("Hubungkan channel YouTube terlebih dahulu melalui menu Pengaturan.");
    navigate("settings");
    return;
  }
  const instrument=youtubeInstruments[jobId];
  activeYoutubeJobId=jobId;
  $("youtubeEditorEmpty").classList.add("hidden");
  $("youtubeEditorContent").classList.remove("hidden");
  $("youtubeModalTitle").textContent=instrument?"Edit Instrumen YT":"Buat Instrumen YT";
  $("youtubeModalDescription").textContent="Atur informasi dan jadwal publikasi video ini di sini.";
  $("youtubeVideoTitle").value=instrument?.title||"Relaxing Instrumental Music | Peaceful Background Music";
  const savedDescription=instrument?.description||"";
  $("youtubeVideoDescription").value=savedDescription&&!isIndonesianYoutubeDescription(savedDescription)?savedDescription:defaultYoutubeDescription(job);
  $("youtubeVideoTags").value=instrument?.tags?.length?instrument.tags:DEFAULT_YOUTUBE_TAGS;
  updateYoutubeTagsCount();
  $("youtubeScheduledAt").value=toLocalDateTime(instrument?.scheduled_at);
  $("youtubePreviewTitle").textContent=job.title||"Video instrumental";
  $("youtubePreviewMeta").textContent=(job.duration_hours||"—")+" jam · "+fmtDate(job.completed_at||job.created_at);
  const drivePreview=$("youtubeDrivePreview"),videoPreview=$("youtubeVideoPreview"),videoEmpty=$("youtubeVideoEmpty");
  drivePreview.classList.add("hidden");drivePreview.removeAttribute("src");
  videoPreview.classList.add("hidden");videoPreview.removeAttribute("src");videoPreview.load();
  videoEmpty.classList.remove("hidden");
  if(job.output_path?.startsWith("gdrive:")){
    drivePreview.src="https://drive.google.com/file/d/"+encodeURIComponent(job.output_path.slice(7))+"/preview";
    drivePreview.classList.remove("hidden");videoEmpty.classList.add("hidden");
  }else if(job.output_path){
    const {data:videoLink}=await client.storage.from(BUCKET).createSignedUrl(job.output_path,3600);
    if(videoLink?.signedUrl){videoPreview.src=videoLink.signedUrl;videoPreview.classList.remove("hidden");videoEmpty.classList.add("hidden");videoPreview.load();}
  }
  youtubeThumbnailPath=instrument?.thumbnail_path||job.thumbnail_path||"";
  $("youtubeThumbnailFile").value="";
  $("youtubeThumbnailPreview").removeAttribute("src");
  $("youtubeThumbnailLabel").textContent="Memuat thumbnail...";
  loadFinishedThumbnail({...job,thumbnail_path:youtubeThumbnailPath},(await client.auth.getSession()).data.session?.access_token||"").then(url=>{if(url){$("youtubeThumbnailPreview").src=url;$("youtubeThumbnailLabel").textContent="Thumbnail yang akan diunggah ke YouTube";}else{$("youtubeThumbnailLabel").textContent="Thumbnail tidak tersedia";}});
  $("youtubeUploadMessage").textContent="";
  $("youtubeUploadProgressWrap").classList.add("hidden");
  $("youtubeUploadProgressBar").style.width="0%";
  $("saveYoutubeInstrument").disabled=false;
  $("saveYoutubeInstrument").textContent=instrument?"Simpan Perubahan":"Simpan Detail";
  const canUpload=instrument&&["draft","failed"].includes(instrument.status);
  $("startYoutubeUpload").style.display=canUpload?"inline-flex":"none";
  $("startYoutubeUpload").disabled=false;
  $("startYoutubeUpload").textContent="Unggah ke YouTube →";
  $("youtubeEditNotice").classList.toggle("hidden",!instrument||["draft","failed"].includes(instrument.status));
  document.querySelectorAll(".finished-library-row").forEach(row=>row.classList.toggle("active",row.dataset.finishedId===jobId));
}
function closeYoutubeEditor(){
  $("youtubeEditorContent").classList.add("hidden");
  $("youtubeEditorEmpty").classList.remove("hidden");
  activeYoutubeJobId=null;
  $("youtubeDrivePreview").removeAttribute("src");
  $("youtubeVideoPreview").pause();$("youtubeVideoPreview").removeAttribute("src");$("youtubeVideoPreview").load();
}
$("cancelYoutubeUpload").addEventListener("click",closeYoutubeEditor);

$("youtubeThumbnailFile").addEventListener("change",()=>{const file=$("youtubeThumbnailFile").files[0];if(!file)return;if(!file.type.startsWith("image/")){toast("Please select an image file for the thumbnail.");return;}const url=URL.createObjectURL(file);$("youtubeThumbnailPreview").src=url;$("youtubeThumbnailLabel").textContent=file.name+" · replacement thumbnail";});
$("finishedGrid").addEventListener("click",async event=>{
  const deleteButton=event.target.closest("[data-delete-finished]");
  const editButton=event.target.closest("[data-youtube-job]");
  const uploadButton=event.target.closest("[data-youtube-upload]");
  if(editButton){openYoutubeEditor(editButton.dataset.youtubeJob);return;}
  if(deleteButton){
    const jobId=deleteButton.dataset.deleteFinished;
    const job=jobs.find(item=>item.id===jobId);
    if(!job)return;
    const confirmed=confirm("HAPUS VIDEO INI BESERTA SEMUA FILE TERKAIT?\n\nVideo hasil render, musik, video latar, thumbnail, instrumen, dan data proyek akan dihapus dari Kretek/Google Drive.\n\nVideo yang sudah diunggah ke YouTube TIDAK akan dihapus. Tindakan ini tidak dapat dibatalkan.");
    if(!confirmed)return;
    deleteButton.disabled=true;deleteButton.textContent="Menghapus file...";
    try{
      const result=await driveApi("/api/delete-finished","POST",{jobId});
      toast("Video dan "+(result.deletedDriveFiles||0)+" file Google Drive berhasil dihapus");
      await loadJobs();
    }catch(error){
      toast(error.message||"Penghapusan gagal");
      deleteButton.disabled=false;deleteButton.textContent="🗑 Hapus Video & Semua File";
    }
  }else if(uploadButton){
    const jobId=uploadButton.dataset.youtubeUpload;
    await openYoutubeEditor(jobId);
    if(activeYoutubeJobId===jobId)$("startYoutubeUpload").click();
  }
});
$("youtubeInstrumentForm").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!activeYoutubeJobId)return;
  const button=$("saveYoutubeInstrument"),message=$("youtubeUploadMessage");
  const title=$("youtubeVideoTitle").value.trim();
  const description=$("youtubeVideoDescription").value.trim();
  const tags=normalizeYoutubeTags($("youtubeVideoTags").value);
  const localSchedule=$("youtubeScheduledAt").value;
  const scheduledAt=localSchedule?new Date(localSchedule):null;
  if(!title){message.textContent="A YouTube title is required.";return;}
  if(!scheduledAt||Number.isNaN(scheduledAt.getTime())||scheduledAt.getTime()<=Date.now()){
    message.textContent="Please set the publishing date and time to a future date.";return;
  }
  button.disabled=true;button.textContent="Saving...";
  try{
    const selectedThumbnail=$("youtubeThumbnailFile").files[0];
    if(selectedThumbnail){const converted=await convertYoutubeThumbnail(selectedThumbnail);youtubeThumbnailPath=await uploadFile(converted,"thumbnail","YouTube thumbnail");}
    if(!youtubeThumbnailPath)throw new Error("No thumbnail is available. Please select a thumbnail image.");
    const existingInstrument=youtubeInstruments[activeYoutubeJobId];
    const payload={user_id:currentUser.id,job_id:activeYoutubeJobId,title,description,tags,thumbnail_path:youtubeThumbnailPath,scheduled_at:scheduledAt.toISOString(),status:existingInstrument?.status||"draft",updated_at:new Date().toISOString()};
    const {data,error}=await client.from("youtube_instruments").upsert(payload,{onConflict:"user_id,job_id"}).select("*").single();
    if(error)throw error;
    youtubeInstruments[activeYoutubeJobId]=data;
    toast("YouTube details saved successfully.");
    renderJobs();await openYoutubeEditor(activeYoutubeJobId);
  }catch(error){message.textContent=error.message||"Could not save YouTube details.";}
  finally{button.disabled=false;button.textContent="Save Changes";}
});
$("startYoutubeUpload").addEventListener("click",async()=>{
  if(!activeYoutubeJobId)return;
  const button=$("startYoutubeUpload"),saveButton=$("saveYoutubeInstrument"),message=$("youtubeUploadMessage"),progressWrap=$("youtubeUploadProgressWrap");
  saveButton.disabled=true;button.disabled=true;button.textContent="Preparing upload...";
  progressWrap.classList.remove("hidden");message.textContent="Saving YouTube details...";
  try{
    const title=$("youtubeVideoTitle").value.trim();
    const description=$("youtubeVideoDescription").value.trim();
    const tags=normalizeYoutubeTags($("youtubeVideoTags").value);
    const schedule=new Date($("youtubeScheduledAt").value);
    if(!title||Number.isNaN(schedule.getTime())||schedule.getTime()<=Date.now())throw new Error("Enter a title and set a future publishing date and time.");
    const selectedThumbnail=$("youtubeThumbnailFile").files[0];
    if(selectedThumbnail){const converted=await convertYoutubeThumbnail(selectedThumbnail);youtubeThumbnailPath=await uploadFile(converted,"thumbnail","YouTube thumbnail");}
    if(!youtubeThumbnailPath)throw new Error("No thumbnail is available. Please select a thumbnail image.");
    const {data:instrument,error:saveError}=await client.from("youtube_instruments").upsert({user_id:currentUser.id,job_id:activeYoutubeJobId,title,description,tags,thumbnail_path:youtubeThumbnailPath,scheduled_at:schedule.toISOString(),status:"draft",updated_at:new Date().toISOString()},{onConflict:"user_id,job_id"}).select("*").single();
    if(saveError)throw saveError;
    youtubeInstruments[activeYoutubeJobId]=instrument;
    message.textContent="Sending upload request...";
    const started=await youtubeApi("/api/youtube?action=upload-start","POST",{jobId:activeYoutubeJobId});
    let result={completed:false,progress:0};
    while(!result.completed){
      await new Promise(resolve=>setTimeout(resolve,4000));
      result=await youtubeApi("/api/youtube?action=upload-status","POST",{sessionId:started.sessionId});
      const pct=Math.max(0,Math.min(100,result.progress||0));
      $("youtubeUploadProgressBar").style.width=pct+"%";
      $("youtubeUploadProgressText").textContent=pct+"%";
      if(result.failed)throw new Error(result.lastError||"The upload service could not upload the video to YouTube.");
      message.textContent=result.completed
        ?"Video uploaded and scheduled on YouTube."
        :(result.lastError?"Upload service is retrying: "+result.lastError:"Uploading video... "+pct+"%");
    }
    message.innerHTML=(result.thumbnailUploaded?"Video, thumbnail, and schedule were successfully sent to YouTube. ":"Video and schedule were sent, but the thumbnail could not be set. Please check YouTube Studio. ")+'<a href="'+escapeHtml(result.youtubeUrl)+'" target="_blank" rel="noopener">Open YouTube Studio ↗</a>';
    button.textContent="Scheduled";
    toast(result.thumbnailUploaded?"Video and thumbnail scheduled successfully.":"Video scheduled; thumbnail needs attention.");
    await loadYoutubeInstruments();renderJobs();
  }catch(error){
    message.textContent=error.message||"YouTube upload failed.";
    try{
      await client.from("youtube_instruments").update({status:"failed",updated_at:new Date().toISOString()}).eq("user_id",currentUser.id).eq("job_id",activeYoutubeJobId);
      await loadYoutubeInstruments();renderJobs();
    }catch(updateError){console.warn("Status instrumen gagal diperbarui:",updateError);}
    saveButton.disabled=false;button.disabled=false;button.textContent="Try Again";
  }
});
function showYoutubeCallbackMessage(){
  const params=new URLSearchParams(window.location.search),status=params.get("youtube");
  if(!status)return;
  if(status==="connected")toast("Channel YouTube berhasil dihubungkan");
  else if(status==="error")toast("Koneksi YouTube gagal: "+(params.get("reason")||"periksa konfigurasi"));
  params.delete("youtube");params.delete("reason");
  const query=params.toString();history.replaceState({}, "", window.location.pathname+(query?"?"+query:"")+window.location.hash);
}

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
