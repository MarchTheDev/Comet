package com.comet.mobile

import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

// Comet Mobile's one screen on Android.
//
// The Android project is made on the build machine by `tauri android init`
// (see .github/workflows/mobile.yml), which writes a MainActivity of its own.
// This file takes its place, for two reasons.
//
// The first:
//
// Android draws an app under the status bar, the navigation bar, the camera
// cut-out and the keyboard. An older system WebView does not tell the page how
// much room those take, so the top of the app would sit under the clock and
// the keyboard would cover what is being typed. Here the room is kept free
// around the page itself, on every Android version, and the page is told there
// is nothing left to keep clear of, so the room is never kept twice.
//
// The second: going back. Every step forward in the app is a step in the
// page's history, and the system's way of going back (the button, or a swipe
// from the edge of the screen) has to take one step back in it, leaving the
// app only when there is none left. On newer Android versions the swipe need
// not arrive as a key press, which is where the page would be listening, and
// then it closes the app from anywhere. It is taken here, in the way that
// works on every version.
class MainActivity : TauriActivity() {
  private fun pageIn(view: View): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) {
        val found = pageIn(view.getChildAt(index))
        if (found != null) return found
      }
    }
    return null
  }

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
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val page = pageIn(content)
        if (page != null && page.canGoBack()) {
          page.goBack()
        } else {
          // Nothing to go back to: the app is put aside, as the system would do.
          isEnabled = false
          onBackPressedDispatcher.onBackPressed()
          isEnabled = true
        }
      }
    })
  }
}
