package com.zfeed.volumekeyscroll

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.Window
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.reflect.Proxy

class VolumeKeyScrollModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var enabled = false
  private var foreground = true
  private var destroyed = false
  private var hookedActivity: Activity? = null
  private var originalCallback: Window.Callback? = null
  private var proxyCallback: Window.Callback? = null

  override fun definition() = ModuleDefinition {
    Name("ZFeedVolumeKeyScroll")
    Events("onVolumeKey")

    Function("setEnabled") { nextEnabled: Boolean ->
      onMain {
        enabled = nextEnabled
        refresh()
      }
    }

    OnActivityEntersForeground {
      onMain {
        foreground = true
        refresh()
      }
    }
    OnActivityEntersBackground {
      onMain {
        foreground = false
        detach()
      }
    }
    OnActivityDestroys { onMain { detach() } }
    OnDestroy {
      onMain {
        destroyed = true
        detach()
      }
    }
  }

  private fun onMain(action: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) action() else main.post(action)
  }

  private fun refresh() {
    if (!enabled || !foreground || destroyed) {
      detach()
      return
    }
    val activity = appContext.currentActivity ?: return
    if (activity.isDestroyed || activity.isFinishing) return
    if (hookedActivity === activity && activity.window?.callback === proxyCallback) {
      return
    }
    detach()
    val window = activity.window ?: return
    val base = window.callback ?: return
    val proxy = Proxy.newProxyInstance(
      Window.Callback::class.java.classLoader,
      arrayOf(Window.Callback::class.java),
    ) { _, method, args ->
      if (method.name == "dispatchKeyEvent" && args != null && args.size == 1) {
        val event = args[0] as? KeyEvent
        if (event != null && handleKeyEvent(event)) {
          return@newProxyInstance true
        }
      }
      if (args == null) method.invoke(base) else method.invoke(base, *args)
    } as Window.Callback

    hookedActivity = activity
    originalCallback = base
    proxyCallback = proxy
    window.callback = proxy
  }

  private fun handleKeyEvent(event: KeyEvent): Boolean {
    if (!enabled || !foreground || destroyed) return false
    val direction = when (event.keyCode) {
      KeyEvent.KEYCODE_VOLUME_UP -> "up"
      KeyEvent.KEYCODE_VOLUME_DOWN -> "down"
      else -> return false
    }
    if (event.action == KeyEvent.ACTION_DOWN) {
      sendEvent("onVolumeKey", mapOf("direction" to direction))
    }
    // Consume both ACTION_DOWN and ACTION_UP so the system volume HUD does not appear.
    return true
  }

  private fun detach() {
    val activity = hookedActivity
    val base = originalCallback
    if (activity != null && base != null && activity.window?.callback === proxyCallback) {
      activity.window?.callback = base
    }
    hookedActivity = null
    originalCallback = null
    proxyCallback = null
  }
}
