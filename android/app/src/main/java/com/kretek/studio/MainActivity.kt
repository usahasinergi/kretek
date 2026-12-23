package com.kretek.studio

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
import org.json.JSONObject
import java.io.IOException

private const val SUPABASE_URL = "https://vcvqtwpwlknpxyzfjyck.supabase.co"
private const val SUPABASE_KEY = "sb_publishable_O1sAJWL-wkBxEE37rIeiXw_nb9RvYDM"
private val panel = Color(0xFF1B202B)
private val gold = Color(0xFFE7B75C)
private val cyan = Color(0xFF55D7E8)
private val client = OkHttpClient()

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { KretekApp() }
    }
}

@Composable
private fun KretekApp() {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var accessToken by remember { mutableStateOf<String?>(null) }
    var userEmail by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    MaterialTheme(colorScheme = darkColorScheme(primary = gold, secondary = cyan, background = Color(0xFF10131A), surface = panel)) {
        Surface(Modifier.fillMaxSize(), color = Color(0xFF10131A)) {
            if (accessToken == null) {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                    Spacer(Modifier.height(30.dp))
                    Text("K", color = gold, fontSize = 64.sp, fontWeight = FontWeight.Black)
                    Text("KRETEK", color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.Black, letterSpacing = 4.sp)
                    Text("VIDEO STUDIO", color = cyan, fontSize = 12.sp, letterSpacing = 5.sp)
                    Spacer(Modifier.height(36.dp))
                    Card(colors = CardDefaults.cardColors(containerColor = panel), shape = RoundedCornerShape(22.dp)) {
                        Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Text("Masuk ke akun", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                            OutlinedTextField(email, { email = it }, label = { Text("Email") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(password, { password = it }, label = { Text("Kata sandi") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                            Button(onClick = {
                                if (email.isBlank() || password.isBlank()) message = "Masukkan email dan kata sandi."
                                else {
                                    loading = true
                                    message = ""
                                    scope.launch {
                                        try {
                                            val result = withContext(Dispatchers.IO) { signIn(email.trim(), password) }
                                            accessToken = result.first
                                            userEmail = result.second
                                        } catch (e: Exception) {
                                            message = e.message ?: "Gagal masuk. Periksa koneksi dan data akun."
                                        } finally { loading = false }
                                    }
                                }
                            }, enabled = !loading, modifier = Modifier.fillMaxWidth().height(52.dp), colors = ButtonDefaults.buttonColors(containerColor = gold, contentColor = Color(0xFF10131A))) {
                                if (loading) CircularProgressIndicator(Modifier.size(20.dp), color = Color(0xFF10131A), strokeWidth = 2.dp) else Text("MASUK", fontWeight = FontWeight.Bold)
                            }
                            if (message.isNotBlank()) Text(message, color = Color(0xFFFF8B8B), fontSize = 13.sp)
                        }
                    }
                    Spacer(Modifier.height(24.dp))
                    Text("Aplikasi Android KRETEK", color = Color.Gray, fontSize = 12.sp)
                }
            } else {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("KRETEK", color = gold, fontWeight = FontWeight.Black, fontSize = 25.sp, letterSpacing = 2.sp)
                            Text("VIDEO STUDIO", color = cyan, fontSize = 10.sp, letterSpacing = 3.sp)
                        }
                        IconButton(onClick = { accessToken = null; password = "" }) { Icon(Icons.Default.Logout, contentDescription = "Keluar", tint = Color.White) }
                    }
                    Spacer(Modifier.height(24.dp))
                    Text("Selamat datang", color = Color.White, fontSize = 25.sp, fontWeight = FontWeight.Bold)
                    Text(userEmail, color = Color.LightGray, fontSize = 13.sp)
                    Spacer(Modifier.height(22.dp))
                    Text("Menu utama", color = gold, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Spacer(Modifier.height(12.dp))
                    MenuTile(Icons.Default.Dashboard, "Dashboard", "Ringkasan aktivitas produksi")
                    MenuTile(Icons.Default.LibraryMusic, "Produksi", "Siapkan musik dan video latar")
                    MenuTile(Icons.Default.QueueMusic, "Antrean Produksi", "Pantau proses render")
                    MenuTile(Icons.Default.VideoLibrary, "Video Jadi", "Lihat hasil video")
                    MenuTile(Icons.Default.Settings, "Pengaturan", "Pengaturan akun dan aplikasi")
                    Spacer(Modifier.height(20.dp))
                    Text("Tahap awal aplikasi. Menu akan dihubungkan ke sistem KRETEK berikutnya.", color = Color.Gray, fontSize = 12.sp)
                }
            }
        }
    }
}

@Composable
private fun MenuTile(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, subtitle: String) {
    Card(Modifier.fillMaxWidth().padding(vertical = 5.dp), colors = CardDefaults.cardColors(containerColor = panel), shape = RoundedCornerShape(16.dp)) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, contentDescription = null, tint = gold, modifier = Modifier.size(28.dp))
            Spacer(Modifier.width(14.dp))
            Column {
                Text(title, color = Color.White, fontWeight = FontWeight.SemiBold)
                Text(subtitle, color = Color.LightGray, fontSize = 12.sp)
            }
        }
    }
}

private fun signIn(email: String, password: String): Pair<String, String> {
    val json = JSONObject().put("email", email).put("password", password)
    val request = Request.Builder()
        .url("$SUPABASE_URL/auth/v1/token?grant_type=password")
        .addHeader("apikey", SUPABASE_KEY)
        .addHeader("Content-Type", "application/json")
        .post(json.toString().toRequestBody("application/json".toMediaType()))
        .build()
    client.newCall(request).execute().use { response ->
        val raw = response.body?.string().orEmpty()
        val data = JSONObject(raw.ifBlank { "{}" })
        if (!response.isSuccessful) {
            val error = data.optString("msg", data.optString("message", "Login gagal (HTTP " + response.code + ")."))
            throw IOException(error)
        }
        val token = data.optString("access_token")
        val accountEmail = data.optJSONObject("user")?.optString("email").orEmpty().ifBlank { email }
        if (token.isBlank()) throw IOException("Token login tidak diterima.")
        return token to accountEmail
    }
}
