package com.kretek.studio

import android.content.Intent
import android.content.Context
import android.media.MediaMetadataRetriever
import android.provider.OpenableColumns
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.io.File
import java.io.FileOutputStream

private const val SUPABASE_URL = "https://vcvqtwpwlknpxyzfjyck.supabase.co"
private const val SUPABASE_KEY = "sb_publishable_O1sAJWL-wkBxEE37rIeiXw_nb9RvYDM"
private val bg = Color(0xFF10131C)
private val panel = Color(0xFF1B202B)
private val gold = Color(0xFFE7B75C)
private val cyan = Color(0xFF55D7E8)
private val muted = Color(0xFFADB5C2)
private val http = OkHttpClient()

data class RenderJob(val id:String,val title:String,val hours:Int,val status:String,val progress:Int,val created:String,val output:String)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { KretekApp { url -> runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } } }
    }
}

@Composable
private fun KretekApp(openUrl:(String)->Unit) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var token by remember { mutableStateOf<String?>(null) }
    var account by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var jobs by remember { mutableStateOf<List<RenderJob>>(emptyList()) }
    var page by remember { mutableStateOf("dashboard") }
    var projectTitle by remember { mutableStateOf("") }
    val selectedAudios = remember { mutableStateListOf<Uri?>(null, null, null, null, null) }
    var selectedAudioIndex by remember { mutableIntStateOf(0) }
    var thumbnailUri by remember { mutableStateOf<Uri?>(null) }
    var backgroundUri by remember { mutableStateOf<Uri?>(null) }
    var durationHours by remember { mutableIntStateOf(1) }
    var productionBusy by remember { mutableStateOf(false) }
    var productionMessage by remember { mutableStateOf("") }
    val context = LocalContext.current
    val scope= rememberCoroutineScope()
    val audioPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) selectedAudios[selectedAudioIndex] = uri
    }
    val thumbnailPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> thumbnailUri = uri }
    val backgroundPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> backgroundUri = uri }

    fun refresh() {
        val current=token ?: return
        scope.launch {
            refreshing=true; error=""
            try { jobs=withContext(Dispatchers.IO){loadJobs(current)} }
            catch(e:Exception){error=e.message ?: "Gagal memuat data produksi."}
            finally { refreshing=false }
        }
    }

    MaterialTheme(colorScheme=darkColorScheme(primary=gold,secondary=cyan,background=bg,surface=panel,onSurface=Color.White)) {
        Surface(Modifier.fillMaxSize(),color=bg) {
            if(token==null) {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center) {
                    Text("K",color=gold,fontSize=64.sp,fontWeight=FontWeight.Black)
                    Text("KRETEK",color=Color.White,fontSize=28.sp,fontWeight=FontWeight.Black,letterSpacing=4.sp)
                    Text("VIDEO STUDIO",color=cyan,fontSize=12.sp,letterSpacing=5.sp)
                    Spacer(Modifier.height(32.dp))
                    Card(colors=CardDefaults.cardColors(containerColor=panel),shape=RoundedCornerShape(22.dp)) {
                        Column(Modifier.padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                            Text("Masuk ke akun",color=Color.White,fontSize=20.sp,fontWeight=FontWeight.Bold)
                            OutlinedTextField(email,{email=it},label={Text("Email")},singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Email),modifier=Modifier.fillMaxWidth())
                            OutlinedTextField(password,{password=it},label={Text("Kata sandi")},singleLine=true,visualTransformation=PasswordVisualTransformation(),modifier=Modifier.fillMaxWidth())
                            Button(onClick={
                                if(email.isBlank()||password.isBlank()) message="Masukkan email dan kata sandi."
                                else { busy=true; message=""; scope.launch {
                                    try {
                                        val auth=withContext(Dispatchers.IO){login(email.trim(),password)}
                                        token=auth.first; account=auth.second
                                        jobs=withContext(Dispatchers.IO){loadJobs(auth.first)}
                                    } catch(e:Exception){message=e.message ?: "Login gagal."}
                                    finally{busy=false}
                                } }
                            },enabled=!busy,modifier=Modifier.fillMaxWidth().height(50.dp),colors=ButtonDefaults.buttonColors(containerColor=gold,contentColor=bg)) {
                                if(busy) CircularProgressIndicator(Modifier.size(20.dp),color=bg) else Text("MASUK",fontWeight=FontWeight.Bold)
                            }
                            if(message.isNotBlank()) Text(message,color=Color(0xFFFF8B8B),fontSize=12.sp)
                        }
                    }
                    Spacer(Modifier.height(18.dp))
                    Text("Aplikasi Android KRETEK",color=muted,fontSize=12.sp)
                }
            } else {
                Scaffold(containerColor=bg,bottomBar={
                    NavigationBar(containerColor=panel) {
                        val tabs=listOf(
                            Triple("dashboard","Home",Icons.Default.Dashboard),
                            Triple("production","Produksi",Icons.Default.LibraryMusic),
                            Triple("queue","Antrean",Icons.Default.QueueMusic),
                            Triple("finished","Video Jadi",Icons.Default.VideoLibrary),
                            Triple("settings","Setelan",Icons.Default.Settings)
                        )
                        tabs.forEach { tab ->
                            NavigationBarItem(selected=page==tab.first,onClick={page=tab.first},icon={Icon(tab.third,contentDescription=tab.second)},label={Text(tab.second,fontSize=9.sp)})
                        }
                    }
                }) { padding ->
                    Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(18.dp)) {
                        Row(verticalAlignment=Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("KRETEK",color=gold,fontWeight=FontWeight.Black,fontSize=25.sp,letterSpacing=2.sp)
                                Text("VIDEO STUDIO",color=cyan,fontSize=10.sp,letterSpacing=3.sp)
                            }
                            IconButton(onClick={refresh()}) {
                                if(refreshing) CircularProgressIndicator(Modifier.size(19.dp),color=gold,strokeWidth=2.dp)
                                else Icon(Icons.Default.Refresh,"Muat ulang",tint=Color.White)
                            }
                        }
                        Spacer(Modifier.height(18.dp))
                        when(page) {
                            "dashboard" -> {
                                Text("Selamat datang",color=Color.White,fontSize=24.sp,fontWeight=FontWeight.Bold)
                                Text(account,color=muted,fontSize=13.sp)
                                Spacer(Modifier.height(18.dp))
                                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                    Stat("Total",jobs.size.toString(),Modifier.weight(1f))
                                    Stat("Antrean",jobs.count{it.status=="queued"||it.status=="processing"}.toString(),Modifier.weight(1f))
                                }
                                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                    Stat("Selesai",jobs.count{it.status=="completed"}.toString(),Modifier.weight(1f))
                                    Stat("Gagal",jobs.count{it.status=="failed"}.toString(),Modifier.weight(1f))
                                }
                                Button(onClick={page="production"},modifier=Modifier.fillMaxWidth(),colors=ButtonDefaults.buttonColors(containerColor=gold,contentColor=bg)) { Icon(Icons.Default.Add,null); Spacer(Modifier.width(6.dp)); Text("Produksi Baru") }
                                OutlinedButton(onClick={page="queue"},modifier=Modifier.fillMaxWidth()) { Text("Lihat antrean produksi") }
                                Section("Produksi terbaru")
                                if(error.isNotBlank()) ErrorBox(error){refresh()}
                                if(jobs.isEmpty()) EmptyBox(if(refreshing)"Memuat data..." else "Belum ada produksi pada akun ini.")
                                jobs.take(5).forEach{JobCard(it)}
                            }
                            "production" -> {
                                Section("Produksi baru")
                                Text("Unggah bahan produksi ke Google Drive yang sudah terhubung.",color=muted,fontSize=13.sp)
                                Spacer(Modifier.height(10.dp))
                                OutlinedTextField(value=projectTitle,onValueChange={projectTitle=it},label={Text("Nama proyek")},singleLine=true,modifier=Modifier.fillMaxWidth())
                                Spacer(Modifier.height(10.dp))
                                Text("Audio (1–5 file)",color=gold,fontWeight=FontWeight.Bold)
                                selectedAudios.forEachIndexed { index, uri ->
                                    Card(colors=CardDefaults.cardColors(containerColor=panel),shape=RoundedCornerShape(12.dp),modifier=Modifier.fillMaxWidth().padding(vertical=3.dp)) {
                                        Row(Modifier.fillMaxWidth().padding(10.dp),verticalAlignment=Alignment.CenterVertically) {
                                            Column(Modifier.weight(1f)) {
                                                Text("Audio ${index+1}",color=Color.White,fontWeight=FontWeight.SemiBold)
                                                Text(uri?.let { displayName(context,it) } ?: if(index==0) "Wajib dipilih" else "Opsional",color=muted,fontSize=11.sp,maxLines=1)
                                            }
                                            TextButton(onClick={selectedAudioIndex=index;audioPicker.launch(arrayOf("audio/*"))}) { Text(if(uri==null)"Pilih" else "Ganti",color=gold) }
                                        }
                                    }
                                }
                                Spacer(Modifier.height(10.dp))
                                Text("Thumbnail YouTube",color=gold,fontWeight=FontWeight.Bold)
                                FilePickerRow(thumbnailUri?.let{displayName(context,it)} ?: "Belum dipilih","Pilih gambar") { thumbnailPicker.launch(arrayOf("image/jpeg","image/png","image/webp")) }
                                Spacer(Modifier.height(8.dp))
                                Text("Video latar (6–11 detik)",color=gold,fontWeight=FontWeight.Bold)
                                FilePickerRow(backgroundUri?.let{displayName(context,it)} ?: "Belum dipilih","Pilih video") { backgroundPicker.launch(arrayOf("video/mp4","video/quicktime")) }
                                Spacer(Modifier.height(14.dp))
                                Text("Durasi produksi",color=gold,fontWeight=FontWeight.Bold)
                                Row(horizontalArrangement=Arrangement.spacedBy(8.dp),modifier=Modifier.fillMaxWidth()) {
                                    listOf(1,2,3,4).forEach { hours ->
                                        FilterChip(selected=durationHours==hours,onClick={durationHours=hours},label={Text("$hours jam")})
                                    }
                                }
                                Spacer(Modifier.height(14.dp))
                                Button(onClick={
                                    val current=token
                                    val audioFiles=selectedAudios.filterNotNull()
                                    if(current==null) productionMessage="Silakan masuk kembali."
                                    else if(audioFiles.isEmpty()||thumbnailUri==null||backgroundUri==null) productionMessage="Pilih minimal satu audio, thumbnail, dan video latar."
                                    else {
                                        productionBusy=true;productionMessage="Menyiapkan unggahan..."
                                        val title=projectTitle.trim().ifBlank{"Produksi KRETEK"}
                                        val thumb=thumbnailUri!!
                                        val background=backgroundUri!!
                                        scope.launch {
                                            try {
                                                val result=withContext(Dispatchers.IO){createProduction(context,current,title,audioFiles,thumb,background,durationHours)}
                                                jobs=withContext(Dispatchers.IO){loadJobs(current)}
                                                productionMessage=result
                                                page="queue"
                                            } catch(e:Exception) { productionMessage=e.message ?: "Produksi gagal dikirim." }
                                            finally { productionBusy=false }
                                        }
                                    }
                                },enabled=!productionBusy,modifier=Modifier.fillMaxWidth().height(50.dp),colors=ButtonDefaults.buttonColors(containerColor=gold,contentColor=bg)) {
                                    if(productionBusy) CircularProgressIndicator(Modifier.size(18.dp),color=bg,strokeWidth=2.dp) else Icon(Icons.Default.CloudUpload,null)
                                    Spacer(Modifier.width(8.dp));Text(if(productionBusy)"Mengirim produksi..." else "Tambahkan ke Antrean",fontWeight=FontWeight.Bold)
                                }
                                if(productionMessage.isNotBlank()) Text(productionMessage,color=if(productionMessage.contains("gagal",true)||productionMessage.contains("tidak",true))Color(0xFFFF8B8B) else cyan,fontSize=12.sp)
                                Text("Render tetap berjalan di server KRETEK. Koneksi Google Drive dan YouTube tetap terpisah seperti di website.",color=muted,fontSize=11.sp)
                            }
                            "queue" -> {
                                Section("Antrean produksi")
                                Text("Pekerjaan menunggu, diproses, atau gagal.",color=muted,fontSize=13.sp)
                                if(error.isNotBlank()) ErrorBox(error){refresh()}
                                val queue=jobs.filter{it.status in listOf("queued","processing","failed")}
                                if(queue.isEmpty()) EmptyBox(if(refreshing)"Memuat antrean..." else "Antrean masih kosong.")
                                queue.forEach{JobCard(it,true)}
                            }
                            "finished" -> {
                                Section("Video jadi")
                                Text("Hasil render dari akun KRETEK.",color=muted,fontSize=13.sp)
                                if(error.isNotBlank()) ErrorBox(error){refresh()}
                                val done=jobs.filter{it.status=="completed"}
                                if(done.isEmpty()) EmptyBox(if(refreshing)"Memuat video..." else "Belum ada video selesai.")
                                done.forEach { job ->
                                    JobCard(job)
                                    if(job.output.startsWith("gdrive:")) {
                                        val id=job.output.removePrefix("gdrive:")
                                        OutlinedButton(onClick={openUrl("https://drive.google.com/file/d/"+id+"/view")},modifier=Modifier.fillMaxWidth()) { Icon(Icons.Default.PlayArrow,null); Text("Buka video di Google Drive") }
                                    }
                                }
                            }
                            else -> {
                                Section("Pengaturan")
                                Card(colors=CardDefaults.cardColors(containerColor=panel)) {
                                    Column(Modifier.padding(16.dp)) {
                                        Text("Akun KRETEK",color=gold,fontWeight=FontWeight.Bold)
                                        Text(account,color=Color.White)
                                        Spacer(Modifier.height(8.dp))
                                        Text("Terhubung ke proyek Supabase KRETEK yang sama dengan website.",color=muted,fontSize=12.sp)
                                    }
                                }
                                Spacer(Modifier.height(14.dp))
                                OutlinedButton(onClick={token=null;password="";jobs=emptyList();page="dashboard"},modifier=Modifier.fillMaxWidth()) { Icon(Icons.Default.Logout,null); Text("Keluar") }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable private fun Stat(label:String,value:String,modifier:Modifier=Modifier) {
    Card(modifier.padding(bottom=8.dp),colors=CardDefaults.cardColors(containerColor=panel),shape=RoundedCornerShape(14.dp)) {
        Column(Modifier.fillMaxWidth().padding(14.dp)){Text(label,color=muted,fontSize=12.sp);Text(value,color=gold,fontSize=26.sp,fontWeight=FontWeight.Bold)}
    }
}
@Composable private fun Section(value:String){Text(value,color=Color.White,fontSize=23.sp,fontWeight=FontWeight.Bold);Spacer(Modifier.height(10.dp))}
@Composable private fun DurationChip(value:String){Surface(color=panel,shape=RoundedCornerShape(10.dp)){Text(value,color=Color.White,modifier=Modifier.padding(horizontal=12.dp,vertical=9.dp))}}
@Composable private fun FilePickerRow(fileName:String,buttonLabel:String,onPick:()->Unit) {
    Card(colors=CardDefaults.cardColors(containerColor=panel),shape=RoundedCornerShape(12.dp),modifier=Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically) {
            Text(fileName,color=muted,fontSize=12.sp,modifier=Modifier.weight(1f),maxLines=2)
            TextButton(onClick=onPick){Text(buttonLabel,color=gold)}
        }
    }
}
@Composable private fun EmptyBox(value:String){Card(Modifier.fillMaxWidth().padding(vertical=8.dp),colors=CardDefaults.cardColors(containerColor=panel)){Text(value,color=muted,modifier=Modifier.padding(16.dp),fontSize=13.sp)}}
@Composable private fun ErrorBox(value:String,retry:()->Unit){Card(Modifier.fillMaxWidth().padding(vertical=8.dp),colors=CardDefaults.cardColors(containerColor=Color(0xFF382326))){Column(Modifier.padding(12.dp)){Text(value,color=Color(0xFFFFB4B4),fontSize=12.sp);TextButton(onClick=retry){Text("Coba lagi",color=gold)}}}}
@Composable private fun JobCard(job:RenderJob,progress:Boolean=false) {
    Card(Modifier.fillMaxWidth().padding(vertical=5.dp),colors=CardDefaults.cardColors(containerColor=panel),shape=RoundedCornerShape(14.dp)) {
        Column(Modifier.padding(14.dp)) {
            Text(job.title,color=Color.White,fontWeight=FontWeight.SemiBold)
            Spacer(Modifier.height(5.dp))
            Row(verticalAlignment=Alignment.CenterVertically) {
                Text(job.hours.toString()+" jam",color=muted,fontSize=12.sp)
                Spacer(Modifier.width(12.dp))
                Text(statusLabel(job.status),color=when(job.status){"completed"->Color(0xFF7DD6A1);"failed"->Color(0xFFFF8B8B);"processing"->cyan;else->gold},fontSize=12.sp,fontWeight=FontWeight.Bold)
            }
            if(progress&&job.status=="processing") {
                Spacer(Modifier.height(8.dp))
                LinearProgressIndicator(progress={job.progress.coerceIn(0,100)/100f},modifier=Modifier.fillMaxWidth(),color=gold)
                Text(job.progress.coerceIn(0,100).toString()+"%",color=muted,fontSize=11.sp)
            }
            if(job.created.isNotBlank()) Text(job.created.replace("T"," ").take(16),color=Color.Gray,fontSize=10.sp)
        }
    }
}
private fun statusLabel(value:String)=when(value){"queued"->"Menunggu";"processing"->"Diproses";"completed"->"Selesai";"failed"->"Gagal";"cancelled"->"Dibatalkan";else->value}

private fun loadJobs(token:String):List<RenderJob> {
    val req=Request.Builder().url(SUPABASE_URL+"/rest/v1/render_jobs?select=*&order=created_at.desc&limit=100")
        .addHeader("apikey",SUPABASE_KEY).addHeader("Authorization","Bearer "+token).get().build()
    http.newCall(req).execute().use { res ->
        val raw=res.body?.string().orEmpty()
        if(!res.isSuccessful) {
            val obj=JSONObject(raw.ifBlank{"{}"})
            throw IOException(obj.optString("message","Gagal memuat data KRETEK (HTTP "+res.code+")."))
        }
        val rows=JSONArray(raw)
        return (0 until rows.length()).map { i ->
            val item=rows.getJSONObject(i)
            RenderJob(item.optString("id"),item.optString("title","Produksi tanpa nama"),item.optInt("duration_hours"),item.optString("status"),item.optInt("progress"),item.optString("created_at"),item.optString("output_path"))
        }
    }
}
private fun login(email:String,password:String):Pair<String,String> {
    val body=JSONObject().put("email",email).put("password",password).toString().toRequestBody("application/json".toMediaType())
    val req=Request.Builder().url(SUPABASE_URL+"/auth/v1/token?grant_type=password").addHeader("apikey",SUPABASE_KEY).post(body).build()
    http.newCall(req).execute().use { res ->
        val raw=res.body?.string().orEmpty()
        val obj=JSONObject(raw.ifBlank{"{}"})
        if(!res.isSuccessful) throw IOException(obj.optString("msg",obj.optString("message","Login gagal (HTTP "+res.code+").")))
        val access=obj.optString("access_token")
        if(access.isBlank()) throw IOException("Token login tidak diterima.")
        return access to (obj.optJSONObject("user")?.optString("email").orEmpty().ifBlank{email})
    }
}

private fun displayName(context:Context,uri:Uri):String {
    var name:String?=null
    context.contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use { c ->
        if(c.moveToFirst()) name=c.getString(0)
    }
    return name ?: uri.lastPathSegment ?: "File"
}
private fun mimeType(context:Context,uri:Uri,fallback:String):String =
    context.contentResolver.getType(uri) ?: fallback
private fun mediaDurationSeconds(context:Context,uri:Uri):Long {
    val retriever=MediaMetadataRetriever()
    return try {
        retriever.setDataSource(context,uri)
        (retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L)/1000L
    } finally { retriever.release() }
}
private fun jsonApi(context:Context,method:String,path:String,token:String,body:JSONObject?=null):JSONObject {
    val builder=Request.Builder().url("https://kretek.vercel.app"+path)
        .addHeader("Authorization","Bearer "+token)
    if(body!=null) builder.addHeader("Content-Type","application/json")
    val request=when(method) {
        "POST" -> builder.post((body?.toString() ?: "{}").toRequestBody("application/json".toMediaType())).build()
        else -> builder.get().build()
    }
    http.newCall(request).execute().use { response ->
        val raw=response.body?.string().orEmpty()
        val obj=JSONObject(raw.ifBlank{"{}"})
        if(!response.isSuccessful) throw IOException(obj.optString("error",obj.optString("message","Permintaan gagal (HTTP ${response.code}).")))
        return obj
    }
}
private fun uploadDriveFile(context:Context,token:String,uri:Uri,folderKey:String,fallbackMime:String):String {
    val name=displayName(context,uri)
    val mime=mimeType(context,uri,fallbackMime)
    val session=jsonApi(context,"POST","/api/google-drive/upload-session",token,
        JSONObject().put("name",name).put("mimeType",mime).put("folderKey",folderKey))
    val uploadUrl=session.optString("uploadUrl")
    if(uploadUrl.isBlank()) throw IOException("Sesi upload Google Drive tidak diterima.")
    val temp=File.createTempFile("kretek-upload-",".bin",context.cacheDir)
    try {
        context.contentResolver.openInputStream(uri)?.use { input -> FileOutputStream(temp).use { output -> input.copyTo(output) } }
            ?: throw IOException("File tidak dapat dibaca: $name")
        val total=temp.length()
        if(total<=0L) throw IOException("File kosong: $name")
        temp.inputStream().use { input ->
            var start=0L
            while(start<total) {
                val expected=minOf(4L*1024*1024,total-start).toInt()
                val chunk=ByteArray(expected)
                var offset=0
                while(offset<expected) {
                    val count=input.read(chunk,offset,expected-offset)
                    if(count<0) break
                    offset+=count
                }
                if(offset!=expected) throw IOException("File terpotong saat dibaca: $name")
                val end=start+offset-1
                val request=Request.Builder().url("https://kretek.vercel.app/api/google-drive/upload-chunk")
                    .put(chunk.toRequestBody("application/octet-stream".toMediaType()))
                    .addHeader("Authorization","Bearer "+token)
                    .addHeader("X-Drive-Upload-Url",uploadUrl)
                    .addHeader("X-File-Mime",mime)
                    .addHeader("Content-Range","bytes ${start}-${end}/${total}").build()
                http.newCall(request).execute().use { response ->
                    val raw=response.body?.string().orEmpty()
                    val result=JSONObject(raw.ifBlank{"{}"})
                    if(!response.isSuccessful) throw IOException(result.optString("error","Upload gagal (HTTP ${response.code})."))
                    if(end==total-1) {
                        val id=result.optJSONObject("file")?.optString("id").orEmpty()
                        if(!result.optBoolean("complete")||id.isBlank()) throw IOException("Google Drive belum menyelesaikan upload.")
                        return "gdrive:"+id
                    }
                }
                start=end+1
            }
        }
        throw IOException("Upload tidak selesai: $name")
    } finally { temp.delete() }
}
private fun createProduction(context:Context,token:String,title:String,audios:List<Uri>,thumbnail:Uri,background:Uri,hours:Int):String {
    if(hours !in 1..4) throw IOException("Pilihan durasi tidak valid.")
    val backgroundSeconds=mediaDurationSeconds(context,background)
    if(backgroundSeconds !in 6L..11L) throw IOException("Video latar harus berdurasi 6–11 detik.")
    val audioSeconds=audios.sumOf { mediaDurationSeconds(context,it) }
    if(audioSeconds<=0L) throw IOException("Durasi audio tidak dapat dibaca. Gunakan file audio yang didukung.")
    jsonApi(context,"POST","/api/google-drive/folders",token,JSONObject())
    val audioPaths=JSONArray()
    audios.forEach { audioPaths.put(uploadDriveFile(context,token,it,"audio","audio/mpeg")) }
    val thumbPath=uploadDriveFile(context,token,thumbnail,"thumbnail","image/jpeg")
    val backgroundPath=uploadDriveFile(context,token,background,"background","video/mp4")
    val userRequest=Request.Builder().url(SUPABASE_URL+"/auth/v1/user")
        .addHeader("apikey",SUPABASE_KEY).addHeader("Authorization","Bearer "+token).get().build()
    val userId=http.newCall(userRequest).execute().use { response ->
        val raw=response.body?.string().orEmpty()
        if(!response.isSuccessful) throw IOException("Tidak dapat memverifikasi akun KRETEK.")
        JSONObject(raw).optString("id")
    }
    if(userId.isBlank()) throw IOException("ID akun tidak ditemukan.")
    val row=JSONObject().put("user_id",userId).put("title",title).put("audio_path",audioPaths.toString())
        .put("thumbnail_path",thumbPath).put("background_path",backgroundPath)
        .put("duration_hours",hours).put("audio_duration_seconds",audioSeconds)
        .put("status","queued")
    val request=Request.Builder().url(SUPABASE_URL+"/rest/v1/render_jobs?select=id")
        .addHeader("apikey",SUPABASE_KEY).addHeader("Authorization","Bearer "+token)
        .addHeader("Content-Type","application/json").addHeader("Prefer","return=representation")
        .post(row.toString().toRequestBody("application/json".toMediaType())).build()
    val jobId=http.newCall(request).execute().use { response ->
        val raw=response.body?.string().orEmpty()
        if(!response.isSuccessful) {
            val obj=JSONObject(raw.ifBlank{"{}"})
            throw IOException(obj.optString("message","Gagal membuat antrean (HTTP ${response.code})."))
        }
        val rows=JSONArray(raw)
        if(rows.length()==0) throw IOException("Antrean tidak mengembalikan ID pekerjaan.")
        rows.getJSONObject(0).optString("id")
    }
    if(jobId.isBlank()) throw IOException("ID pekerjaan tidak valid.")
    jsonApi(context,"POST","/api/trigger-render",token,JSONObject().put("jobId",jobId))
    return "Produksi berhasil ditambahkan ke antrean."
}
