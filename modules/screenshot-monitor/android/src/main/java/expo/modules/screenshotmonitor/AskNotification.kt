package expo.modules.screenshotmonitor

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * "Analyse this screenshot?" with its buttons in the collapsed notification.
 *
 * Android keeps ordinary action buttons hidden until the user expands a
 * notification, so the row with the buttons is drawn here instead.
 */
internal object AskNotification {
  const val EXTRA_ASSET_ID = "assetId"
  const val EXTRA_ANALYSE = "analyse"
  private const val ID = 4202

  private fun tag(assetId: String) = "ask-$assetId"

  fun show(
    context: Context,
    assetId: String,
    channelId: String,
    title: String,
    yes: String,
    no: String,
    rtl: Boolean,
  ) {
    val views = RemoteViews(context.packageName, R.layout.recall_ask).apply {
      // The app's language may differ from the phone's.
      setInt(
        R.id.recall_ask_row,
        "setLayoutDirection",
        if (rtl) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR,
      )
      setTextViewText(R.id.recall_ask_title, title)
      setTextViewText(R.id.recall_ask_yes, yes)
      setTextViewText(R.id.recall_ask_no, no)
      setOnClickPendingIntent(R.id.recall_ask_yes, answer(context, assetId, true))
      setOnClickPendingIntent(R.id.recall_ask_no, answer(context, assetId, false))
    }

    val builder = NotificationCompat.Builder(context, channelId)
      .setSmallIcon(context.applicationInfo.icon)
      .setColor(0xFF6950E5.toInt())
      // Used where custom views are not shown, such as on a watch.
      .setContentTitle(title)
      .setStyle(NotificationCompat.DecoratedCustomViewStyle())
      .setCustomContentView(views)
      .setCustomBigContentView(views)
      .setCustomHeadsUpContentView(views)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setAutoCancel(true)

    // Tapping anywhere else only opens Recall, which asks again there.
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      builder.setContentIntent(PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE))
    }

    // The caller has already checked the permission; this covers a race with it.
    runCatching { NotificationManagerCompat.from(context).notify(tag(assetId), ID, builder.build()) }
  }

  fun dismiss(context: Context, assetId: String) {
    NotificationManagerCompat.from(context).cancel(tag(assetId), ID)
  }

  /** A button starts the analyse service directly, also while the app is closed. */
  private fun answer(context: Context, assetId: String, analyse: Boolean): PendingIntent {
    val intent = Intent(context, ScreenshotAnalyseService::class.java)
      // Extras alone do not tell two pending intents apart; the data does.
      .setData(Uri.parse("recall://ask/${Uri.encode(assetId)}/$analyse"))
      .putExtra(EXTRA_ASSET_ID, assetId)
      .putExtra(EXTRA_ANALYSE, analyse)
    return PendingIntent.getService(
      context,
      0,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }
}
