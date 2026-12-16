plugins {
    id("com.android.application")
}

val geckoViewVersion = "162.0.20261204170453"
val signingStore = providers.environmentVariable("ANDROID_KEYSTORE_PATH").orNull

android {
    namespace = "com.sharetronic.qualityworkbench"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.sharetronic.qualityworkbench"
        minSdk = 26
        targetSdk = 35
        versionCode = 8
        versionName = "0.8.0"
    }

    flavorDimensions += "abi"
    productFlavors {
        create("arm64") {
            dimension = "abi"
            ndk.abiFilters += "arm64-v8a"
        }
        create("armv7") {
            dimension = "abi"
            ndk.abiFilters += "armeabi-v7a"
        }
    }

    signingConfigs {
        if (signingStore != null) {
            create("release") {
                storeFile = file(signingStore)
                storeType = "PKCS12"
                storePassword = providers.environmentVariable("ANDROID_KEYSTORE_PASSWORD").get()
                keyAlias = providers.environmentVariable("ANDROID_KEY_ALIAS").get()
                keyPassword = providers.environmentVariable("ANDROID_KEY_PASSWORD").get()
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".preview"
            versionNameSuffix = "-preview"
        }
        release {
            isMinifyEnabled = false
            if (signingStore != null) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
}

tasks.register<Copy>("syncQmsAutomation") {
    from(rootProject.projectDir.parentFile) {
        include("content.js", "sync.js")
    }
    into(layout.projectDirectory.dir("src/main/assets/qms"))
}

tasks.register<Copy>("syncThirdPartyNotices") {
    from(rootProject.projectDir.parentFile.resolve("android/THIRD-PARTY-NOTICES.md"))
    into(layout.projectDirectory.dir("src/main/assets/licenses"))
}

tasks.named("preBuild").configure {
    dependsOn("syncQmsAutomation", "syncThirdPartyNotices")
}

dependencies {
    add("arm64Implementation", "org.mozilla.geckoview:geckoview-arm64-v8a:$geckoViewVersion")
    add("armv7Implementation", "org.mozilla.geckoview:geckoview-armeabi-v7a:$geckoViewVersion")
}
