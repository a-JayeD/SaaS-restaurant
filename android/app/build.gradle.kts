import java.util.Properties

plugins { id("com.android.application") }

// The website this app opens. The site must serve /.well-known/assetlinks.json with this app's signing fingerprint.
val webHost = "restaurant-os-bd.pages.dev"

// The signing key lives OUTSIDE this (public) repository. Losing it means existing installs can never be updated.
val signingFile = file(System.getenv("RESTAURANT_OS_SIGNING")
    ?: "${System.getProperty("user.home")}/restaurant-os-signing/signing.properties")
val signing = Properties().apply { if (signingFile.exists()) signingFile.inputStream().use { load(it) } }

android {
    namespace = "com.restaurantosbd.app"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.restaurantosbd.app"   // permanent: never change after sharing the APK
        minSdk = 26
        targetSdk = 36
        versionCode = 1                            // +1 for every new APK
        versionName = "1.0.0"
        manifestPlaceholders["webHost"] = webHost
        resValue("string", "launch_url", "https://$webHost/login")
        resValue("string", "asset_statements",
            """[{\"relation\":[\"delegate_permission/common.handle_all_urls\"],\"target\":{\"namespace\":\"web\",\"site\":\"https://$webHost\"}}]""")
    }
    buildFeatures { resValues = true }

    signingConfigs {
        if (signing.isNotEmpty()) create("release") {
            storeFile = signingFile.resolveSibling(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release")
        }
    }
}

dependencies { implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0") }
