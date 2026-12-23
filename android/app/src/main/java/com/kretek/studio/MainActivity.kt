package com.kretek.studio

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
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
    val scope= rememberCoroutineScope()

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
                                Card(colors=CardDefaults.cardColors(containerColor=panel),shape=RoundedCornerShape(18.dp)) {
                                    Column(Modifier.padding(18.dp),verticalArrangement=Arrangement.spacedBy(10.dp)) {
                                        Icon(Icons.Default.LibraryMusic,null,tint=gold,modifier=Modifier.size(34.dp))
                                        Text("Form produksi native sedang disiapkan",color=Color.White,fontWeight=FontWeight.Bold,fontSize=18.sp)
                                        Text("Tahap berikutnya akan ditambahkan pemilihan 1–5 audio, thumbnail, video latar, durasi, lalu pengiriman ke mesin render KRETEK yang sudah ada. Render tetap berlangsung di server, bukan di HP.",color=muted,fontSize=13.sp)
                                    }
                                }
                                Spacer(Modifier.height(14.dp))
                                Text("Target durasi",color=gold,fontWeight=FontWeight.Bold)
                                Row(horizontalArrangement=Arrangement.spacedBy(7.dp)){listOf("1 jam","2 jam","4 jam").forEach{DurationChip(it)}}
                                Row(horizontalArrangement=Arrangement.spacedBy(7.dp)){listOf("6 jam","8 jam").forEach{DurationChip(it)}}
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
