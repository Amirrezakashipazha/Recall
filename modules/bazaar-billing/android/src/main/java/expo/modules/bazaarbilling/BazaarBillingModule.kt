package expo.modules.bazaarbilling

import android.util.Base64
import androidx.activity.ComponentActivity
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import ir.cafebazaar.poolakey.Connection
import ir.cafebazaar.poolakey.Payment
import ir.cafebazaar.poolakey.config.PaymentConfiguration
import ir.cafebazaar.poolakey.config.SecurityCheck
import ir.cafebazaar.poolakey.entity.PurchaseInfo
import ir.cafebazaar.poolakey.entity.PurchaseState
import ir.cafebazaar.poolakey.request.PurchaseRequest
import java.security.KeyFactory
import java.security.spec.X509EncodedKeySpec

private const val UNAVAILABLE = "E_UNAVAILABLE"
private const val CANCELED = "E_CANCELED"
private const val FAILED = "E_FAILED"
private const val BAD_KEY = "E_BAD_KEY"

/**
 * Subscriptions through Cafe Bazaar. Purchases are checked on the phone against
 * the app's RSA public key, so no server is involved.
 */
class BazaarBillingModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BazaarBilling")

    AsyncFunction("getSubscriptions") { rsaKey: String, promise: Promise ->
      session(rsaKey, promise) { payment, finish ->
        payment.getSubscribedProducts {
          querySucceed { purchases -> finish { promise.resolve(purchases.map(::toMap)) } }
          queryFailed { error -> finish { promise.reject(FAILED, error.message, error) } }
        }
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getPrices") { rsaKey: String, productIds: List<String>, promise: Promise ->
      session(rsaKey, promise) { payment, finish ->
        payment.getSubscriptionSkuDetails(productIds) {
          getSkuDetailsSucceed { details ->
            finish { promise.resolve(details.associate { it.sku to it.price }) }
          }
          getSkuDetailsFailed { error -> finish { promise.reject(FAILED, error.message, error) } }
        }
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("subscribe") { rsaKey: String, productId: String, promise: Promise ->
      val activity = appContext.currentActivity as? ComponentActivity
      if (activity == null) {
        promise.reject(FAILED, "No screen to open Bazaar from", null)
      } else {
        session(rsaKey, promise) { payment, finish ->
          payment.subscribeProduct(activity.activityResultRegistry, PurchaseRequest(productId, null, null)) {
            purchaseSucceed { purchase -> finish { promise.resolve(toMap(purchase)) } }
            purchaseCanceled { finish { promise.reject(CANCELED, "Purchase canceled", null) } }
            purchaseFailed { error -> finish { promise.reject(FAILED, error.message, error) } }
            failedToBeginFlow { error -> finish { promise.reject(FAILED, error.message, error) } }
          }
        }
      }
    }.runOnQueue(Queues.MAIN)
  }

  /**
   * One connection for one request. A `Payment` cannot be used again after it
   * disconnects, so each request gets its own. `finish` answers only once:
   * the SDK may call back more than once (paged queries, reconnects).
   */
  private fun session(
    rsaKey: String,
    promise: Promise,
    request: (Payment, finish: (() -> Unit) -> Unit) -> Unit
  ) {
    // The SDK crashes on a key it cannot parse, so check it first.
    try {
      KeyFactory.getInstance("RSA")
        .generatePublic(X509EncodedKeySpec(Base64.decode(rsaKey, Base64.DEFAULT)))
    } catch (error: Exception) {
      promise.reject(BAD_KEY, "The Bazaar RSA key is not valid", error)
      return
    }

    val context = appContext.reactContext?.applicationContext
    if (context == null) {
      promise.reject(FAILED, "No Android context", null)
      return
    }

    val payment = Payment(context, PaymentConfiguration(localSecurityCheck = SecurityCheck.Enable(rsaKey)))
    var connection: Connection? = null
    var started = false
    var finished = false

    fun finish(answer: () -> Unit) {
      if (finished) return
      finished = true
      answer()
      connection?.disconnect()
    }

    connection = payment.connect {
      connectionSucceed {
        if (!started) {
          started = true
          request(payment, ::finish)
        }
      }
      connectionFailed { error -> finish { promise.reject(UNAVAILABLE, error.message, error) } }
      disconnected { finish { promise.reject(UNAVAILABLE, "Bazaar disconnected", null) } }
    }
  }

  private fun toMap(purchase: PurchaseInfo): Map<String, Any> = mapOf(
    "productId" to purchase.productId,
    "purchaseTime" to purchase.purchaseTime.toDouble(),
    "active" to (purchase.purchaseState == PurchaseState.PURCHASED)
  )
}
