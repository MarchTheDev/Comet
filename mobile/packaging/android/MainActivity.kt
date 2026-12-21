package com.comet.mobile

import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

// Comet Mobile's one screen on Android.
//
// The Android project is made on the build machine by `tauri android init`
// (see .github/workflows/mobile.yml), which writes a MainActivity of its own.
// This file takes its place, for one reason:
//
// Android draws an app under the status bar, the navigation bar, the camera
// cut-out and the keyboard. An older system WebView does not tell the page how
// much room those take, so the top of the app would sit under the clock and
// the keyboard would cover what is being typed. Here the room is kept free
// around the page itself, on every Android version, and the page is told there
// is nothing left to keep clear of, so the room is never kept twice.
class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val taken = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
      )
      view.setPadding(taken.left, taken.top, taken.right, taken.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }
}
