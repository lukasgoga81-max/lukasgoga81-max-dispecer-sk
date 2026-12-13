import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Verzia prichádza z GitHub Actions (tag v0.1.0 → 0.1.0). Lokálne sa použije vývojová.
val appVersion: String = System.getenv("APP_VERSION") ?: "0.1.0"
val appVersionCode: Int = appVersion.split(".").map { it.toIntOrNull() ?: 0 }
    .let { (it.getOrElse(0) { 0 } * 10000) + (it.getOrElse(1) { 0 } * 100) + it.getOrElse(2) { 0 } }
    .coerceAtLeast(1)

// Podpisový kľúč: v GitHub Actions z Secrets, lokálne z keystore.properties (nie je v gite).
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun signingValue(env: String, prop: String): String? = System.getenv(env) ?: keystoreProps.getProperty(prop)
val storeFilePath = signingValue("ANDROID_KEYSTORE_PATH", "storeFile")

android {
    namespace = "sk.dispecer.game"
    compileSdk = 35

    defaultConfig {
        applicationId = "sk.dispecer.game"
        minSdk = 26
        targetSdk = 35
        versionCode = appVersionCode
        versionName = appVersion
    }

    signingConfigs {
        if (storeFilePath != null) {
            create("release") {
                storeFile = file(storeFilePath)
                storePassword = signingValue("ANDROID_KEYSTORE_PASSWORD", "storePassword")
                keyAlias = signingValue("ANDROID_KEY_ALIAS", "keyAlias")
                keyPassword = signingValue("ANDROID_KEY_PASSWORD", "keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (storeFilePath != null) signingConfigs.getByName("release")
                            else signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/gameAssets"))
}

// Skopíruje spoločnú hru z ../game do assets/game a doplní verziu.
val copyGame by tasks.registering(Copy::class) {
    from(rootProject.file("../game"))
    into(layout.buildDirectory.dir("generated/gameAssets/game"))
    inputs.property("version", appVersion)
    filesMatching("index.html") {
        filter { line -> line.replace("__VERSION__", appVersion) }
    }
}
tasks.named("preBuild") { dependsOn(copyGame) }

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
}
