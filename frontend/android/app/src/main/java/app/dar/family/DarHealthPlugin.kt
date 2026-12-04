package app.dar.family

import android.content.Intent
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BloodGlucoseRecord
import androidx.health.connect.client.records.BloodPressureRecord
import androidx.health.connect.client.records.BodyTemperatureRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeightRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RespiratoryRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.reflect.KClass

/**
 * Reads health readings from Android Health Connect (Samsung Health, Omron,
 * Accu-Chek and others write into it). Only reads: Dar never writes back.
 *
 * Times go to the web app as the phone's local wall time, the way the Vitals
 * page stores them. A watch's heart rate (one sample every few minutes) is
 * turned into one value a day here, so the upload stays small.
 */
@CapacitorPlugin(name = "DarHealth")
class DarHealthPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val kinds: Map<String, List<KClass<out Record>>> = mapOf(
        "weight" to listOf(WeightRecord::class),
        "height" to listOf(HeightRecord::class),
        "blood_pressure" to listOf(BloodPressureRecord::class),
        "blood_glucose" to listOf(BloodGlucoseRecord::class),
        "heart_rate" to listOf(RestingHeartRateRecord::class, HeartRateRecord::class),
        "oxygen_saturation" to listOf(OxygenSaturationRecord::class),
        "respiratory_rate" to listOf(RespiratoryRateRecord::class),
        "temperature" to listOf(BodyTemperatureRecord::class),
    )

    private fun permissionsFor(names: List<String>): Set<String> =
        names.flatMap { kinds[it] ?: emptyList() }
            .map { HealthPermission.getReadPermission(it) }
            .toSet()

    private fun namesOf(call: PluginCall): List<String> {
        val arr = call.getArray("kinds")
        val list = arr?.toList<String>() ?: emptyList()
        return if (list.isEmpty()) kinds.keys.toList() else list.filter { it in kinds }
    }

    private fun client(): HealthConnectClient? =
        if (HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE)
            HealthConnectClient.getOrCreate(context) else null

    /** available | not_installed | update_needed */
    @PluginMethod
    fun status(call: PluginCall) {
        val status = when (HealthConnectClient.getSdkStatus(context)) {
            HealthConnectClient.SDK_AVAILABLE -> "available"
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update_needed"
            else -> "not_installed"
        }
        val client = client()
        if (client == null) {
            call.resolve(JSObject().apply { put("status", status); put("granted", JSArray()) })
            return
        }
        scope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                val names = kinds.filter { (_, types) ->
                    types.any { HealthPermission.getReadPermission(it) in granted }
                }.keys
                call.resolve(JSObject().apply {
                    put("status", status)
                    put("granted", JSArray(names.toList()))
                    // without it Health Connect only gives 30 days before the first "allow"
                    put("history", HISTORY in granted)
                })
            } catch (e: Exception) {
                call.reject(e.message ?: "Health Connect error")
            }
        }
    }

    @PluginMethod
    fun askPermission(call: PluginCall) {
        if (client() == null) {
            call.reject("Health Connect is not available on this phone", "UNAVAILABLE")
            return
        }
        val wanted = permissionsFor(namesOf(call)) + HISTORY
        val intent = PermissionController.createRequestPermissionResultContract()
            .createIntent(context, wanted)
        startActivityForResult(call, intent, "permissionsDone")
    }

    @ActivityCallback
    private fun permissionsDone(call: PluginCall, result: ActivityResult) {
        // the answer is read again from Health Connect, which is the truth
        status(call)
    }

    /** Opens Health Connect's own settings, where permissions can be changed. */
    @PluginMethod
    fun openSettings(call: PluginCall) {
        try {
            val intent = Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
            activity.startActivity(intent)
            call.resolve()
        } catch (e: Exception) {
            call.reject("Could not open Health Connect")
        }
    }

    /** Opens the Play Store page to install or update Health Connect. */
    @PluginMethod
    fun install(call: PluginCall) {
        try {
            val uri = android.net.Uri.parse(
                "market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding"
            )
            activity.startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage("com.android.vending"))
            call.resolve()
        } catch (e: Exception) {
            call.reject("Play Store is not available")
        }
    }

    private val fmt = DateTimeFormatter.ISO_LOCAL_DATE_TIME
    private val HISTORY = "android.permission.health.READ_HEALTH_DATA_HISTORY"

    private fun local(time: Instant, offset: ZoneOffset?): String {
        val zone: ZoneId = offset ?: ZoneId.systemDefault()
        return LocalDateTime.ofInstant(time, zone).withNano(0).format(fmt)
    }

    private fun deviceOf(r: Record): String? {
        val d = r.metadata.device
        val name = listOfNotNull(d?.manufacturer, d?.model).joinToString(" ").trim()
        return name.ifEmpty { null }
    }

    private suspend fun <T : Record> readAll(
        client: HealthConnectClient, type: KClass<T>, since: Instant,
    ): List<T> {
        val out = mutableListOf<T>()
        var token: String? = null
        do {
            val response = client.readRecords(
                ReadRecordsRequest(
                    recordType = type,
                    timeRangeFilter = TimeRangeFilter.after(since),
                    pageSize = 1000,
                    pageToken = token,
                )
            )
            out += response.records
            token = response.pageToken
        } while (token != null && out.size < 200_000)
        return out
    }

    /**
     * Reads every granted kind since `since` (ISO instant). Kinds without
     * permission are skipped and listed in `skipped`.
     */
    @PluginMethod
    fun read(call: PluginCall) {
        val client = client() ?: run {
            call.reject("Health Connect is not available on this phone", "UNAVAILABLE")
            return
        }
        val since = try {
            Instant.parse(call.getString("since") ?: "")
        } catch (e: Exception) {
            Instant.now().minusSeconds(30L * 24 * 3600)
        }
        val names = namesOf(call)
        scope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                fun ok(t: KClass<out Record>) = HealthPermission.getReadPermission(t) in granted
                val records = JSArray()
                val skipped = JSArray()
                fun add(type: String, time: String, block: JSObject.() -> Unit) {
                    records.put(JSObject().apply { put("type", type); put("time", time); block() })
                }
                for (name in names) {
                    if (kinds[name]!!.none { ok(it) }) { skipped.put(name); continue }
                    when (name) {
                        "weight" -> readAll(client, WeightRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset)) { put("value", it.weight.inKilograms); put("unit", "kg") }
                        }
                        "height" -> readAll(client, HeightRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset)) { put("value", it.height.inMeters); put("unit", "m") }
                        }
                        "blood_pressure" -> readAll(client, BloodPressureRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset)) {
                                put("systolic", it.systolic.inMillimetersOfMercury)
                                put("diastolic", it.diastolic.inMillimetersOfMercury)
                                deviceOf(it)?.let { d -> put("device", d) }
                            }
                        }
                        "blood_glucose" -> readAll(client, BloodGlucoseRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset)) {
                                put("value", it.level.inMillimolesPerLiter); put("unit", "mmol/L")
                                deviceOf(it)?.let { d -> put("device", d) }
                            }
                        }
                        "heart_rate" -> {
                            if (ok(RestingHeartRateRecord::class)) {
                                readAll(client, RestingHeartRateRecord::class, since).forEach {
                                    add(name, local(it.time, it.zoneOffset)) { put("value", it.beatsPerMinute); put("resting", true) }
                                }
                            }
                            if (ok(HeartRateRecord::class)) {
                                // a watch records thousands of beats a day: ask Health
                                // Connect for one average a day instead, a year at a time
                                val zone = ZoneId.systemDefault()
                                var from = LocalDateTime.ofInstant(since, zone).toLocalDate().atStartOfDay()
                                val end = LocalDateTime.now(zone)
                                while (from.isBefore(end)) {
                                    val to = minOf(from.plusDays(365), end)
                                    client.aggregateGroupByPeriod(
                                        AggregateGroupByPeriodRequest(
                                            metrics = setOf(HeartRateRecord.BPM_AVG),
                                            timeRangeFilter = TimeRangeFilter.between(from, to),
                                            timeRangeSlicer = Period.ofDays(1),
                                        )
                                    ).forEach { day ->
                                        day.result[HeartRateRecord.BPM_AVG]?.let { bpm ->
                                            add(name, day.startTime.withHour(12).format(fmt)) { put("value", bpm) }
                                        }
                                    }
                                    from = to
                                }
                            }
                        }
                        "oxygen_saturation" -> readAll(client, OxygenSaturationRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset)) { put("value", it.percentage.value) }
                        }
                        "respiratory_rate" -> readAll(client, RespiratoryRateRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset)) { put("value", it.rate) }
                        }
                        "temperature" -> readAll(client, BodyTemperatureRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset)) { put("value", it.temperature.inCelsius); put("unit", "degC") }
                        }
                    }
                }
                call.resolve(JSObject().apply {
                    put("records", records)
                    put("skipped", skipped)
                    put("until", Instant.now().toString())
                })
            } catch (e: Exception) {
                call.reject(e.message ?: "Health Connect error")
            }
        }
    }
}
