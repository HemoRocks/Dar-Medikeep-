package app.dar.family

import android.content.Intent
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.changes.DeletionChange
import androidx.health.connect.client.changes.UpsertionChange
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BloodGlucoseRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.HydrationRecord
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.Vo2MaxRecord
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
import androidx.health.connect.client.request.ChangesTokenRequest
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
        "sleep" to listOf(SleepSessionRecord::class),
        "steps" to listOf(StepsRecord::class),
        "distance" to listOf(DistanceRecord::class),
        "active_calories" to listOf(ActiveCaloriesBurnedRecord::class),
        "exercise" to listOf(ExerciseSessionRecord::class),
        "hrv" to listOf(HeartRateVariabilityRmssdRecord::class),
        "resting_heart_rate" to listOf(RestingHeartRateRecord::class),
        "body_fat" to listOf(BodyFatRecord::class),
        "vo2_max" to listOf(Vo2MaxRecord::class),
        "hydration" to listOf(HydrationRecord::class),
        "nutrition" to listOf(NutritionRecord::class),
    )

    private val exerciseNames: Map<Int, String> = mapOf(
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING to "walking",
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING to "running",
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL to "treadmill",
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING to "cycling",
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY to "exercise_bike",
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL to "swimming",
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER to "swimming",
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING to "hiking",
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA to "yoga",
        ExerciseSessionRecord.EXERCISE_TYPE_PILATES to "pilates",
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING to "strength",
        ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING to "strength",
        ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL to "elliptical",
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE to "rowing",
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING to "stairs",
        ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING to "hiit",
        ExerciseSessionRecord.EXERCISE_TYPE_DANCING to "dancing",
        ExerciseSessionRecord.EXERCISE_TYPE_FOOTBALL_AMERICAN to "football",
        ExerciseSessionRecord.EXERCISE_TYPE_SOCCER to "football",
        ExerciseSessionRecord.EXERCISE_TYPE_TENNIS to "tennis",
        ExerciseSessionRecord.EXERCISE_TYPE_BADMINTON to "badminton",
        ExerciseSessionRecord.EXERCISE_TYPE_PADDLING to "paddling",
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
            // Dar never writes to Health Connect; skip anything that claims to be ours
            out += response.records.filter { it.metadata.dataOrigin.packageName != context.packageName }
            token = response.pageToken
        } while (token != null && out.size < 200_000)
        return out
    }

    /**
     * One value a day from Health Connect's own totals (it removes double
     * counting when the phone and a watch both count steps), a year a call.
     */
    private suspend fun daily(
        client: HealthConnectClient,
        since: Instant,
        metrics: Set<AggregateMetric<*>>,
        each: (String, androidx.health.connect.client.aggregate.AggregationResult) -> Unit,
    ) {
        val zone = ZoneId.systemDefault()
        var from = LocalDateTime.ofInstant(since, zone).toLocalDate().atStartOfDay()
        val end = LocalDateTime.now(zone)
        while (from.isBefore(end)) {
            val to = minOf(from.plusDays(365), end)
            client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(
                    metrics = metrics,
                    timeRangeFilter = TimeRangeFilter.between(from, to),
                    timeRangeSlicer = Period.ofDays(1),
                )
            ).forEach { day -> each(day.startTime.toLocalDate().atStartOfDay().format(fmt), day.result) }
            from = to
        }
    }

    private fun minutes(a: Instant, b: Instant): Long = java.time.Duration.between(a, b).toMinutes()

    // The start (or the single instant) of a record. Health Connect's abstract record types are not visible here, so list the concrete ones.
    private fun startOf(r: Record): Instant? = when (r) {
        is WeightRecord -> r.time
        is HeightRecord -> r.time
        is BodyFatRecord -> r.time
        is HeartRateRecord -> r.startTime
        is RestingHeartRateRecord -> r.time
        is BloodGlucoseRecord -> r.time
        is BloodPressureRecord -> r.time
        is BodyTemperatureRecord -> r.time
        is OxygenSaturationRecord -> r.time
        is RespiratoryRateRecord -> r.time
        is Vo2MaxRecord -> r.time
        is HeartRateVariabilityRmssdRecord -> r.time
        is SleepSessionRecord -> r.startTime
        is ExerciseSessionRecord -> r.startTime
        is StepsRecord -> r.startTime
        is DistanceRecord -> r.startTime
        is ActiveCaloriesBurnedRecord -> r.startTime
        is HydrationRecord -> r.startTime
        is NutritionRecord -> r.startTime
        else -> null
    }

    /**
     * Asks Health Connect what changed since the last sync, one changes
     * token per kind (`tokens`, as the last call returned them). Per kind:
     *  - ok: `since` is the earliest time an added or edited record touches
     *    (absent when nothing was added), `deleted` lists removed record ids
     *  - new: no token yet, or the granted record types changed
     *  - expired: Health Connect dropped the token (30 days unused)
     * For new and expired kinds the app reads from its own last-read time.
     * The returned `tokens` are fetched before any reading, so nothing that
     * arrives during the sync is missed; the app keeps them only after the
     * upload worked, so a failed sync is simply done again.
     */
    @PluginMethod
    fun changes(call: PluginCall) {
        val client = client() ?: run {
            call.reject("Health Connect is not available on this phone", "UNAVAILABLE")
            return
        }
        val names = namesOf(call)
        val old = call.getObject("tokens") ?: JSObject()
        scope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                val tokens = JSObject()
                val out = JSObject()
                for (name in names) {
                    val types = kinds[name]!!.filter { kind -> HealthPermission.getReadPermission(kind) in granted }
                    if (types.isEmpty()) continue
                    // the key names the record types, so a newly allowed type starts over
                    val key = name + ":" + types.mapNotNull { it.simpleName }.sorted().joinToString(",")
                    val result = JSObject()
                    val token = old.getString(key)
                    if (token == null) {
                        result.put("status", "new")
                        tokens.put(key, client.getChangesToken(ChangesTokenRequest(types.toSet())))
                        out.put(name, result)
                        continue
                    }
                    var next: String = token
                    var earliest: Instant? = null
                    val deleted = JSArray()
                    var expired = false
                    var rounds = 0
                    try {
                        do {
                            val response = client.getChanges(next)
                            if (response.changesTokenExpired) { expired = true; break }
                            for (change in response.changes) {
                                when (change) {
                                    is UpsertionChange -> {
                                        val r = change.record
                                        if (r.metadata.dataOrigin.packageName == context.packageName) continue
                                        val at = startOf(r)
                                        if (at != null && (earliest == null || at < earliest)) earliest = at
                                    }
                                    is DeletionChange -> deleted.put(change.recordId)
                                }
                            }
                            next = response.nextChangesToken
                            rounds++
                        } while (response.hasMore && rounds < 500)
                    } catch (e: Exception) {
                        // an unusable token is handled like an expired one
                        expired = true
                    }
                    if (expired) {
                        result.put("status", "expired")
                        tokens.put(key, client.getChangesToken(ChangesTokenRequest(types.toSet())))
                    } else {
                        result.put("status", "ok")
                        earliest?.let { result.put("since", it.toString()) }
                        if (deleted.length() > 0) result.put("deleted", deleted)
                        tokens.put(key, next)
                    }
                    out.put(name, result)
                }
                call.resolve(JSObject().apply {
                    put("kinds", out)
                    put("tokens", tokens)
                })
            } catch (e: Exception) {
                call.reject(e.message ?: "Health Connect error")
            }
        }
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
                // a record carries Health Connect's id and last-changed time, so
                // the server can skip repeats, replace edits and apply deletions
                fun add(type: String, time: String, r: Record? = null, block: JSObject.() -> Unit) {
                    records.put(JSObject().apply {
                        put("type", type); put("time", time)
                        r?.let { put("id", it.metadata.id); put("version", it.metadata.lastModifiedTime.toEpochMilli()) }
                        block()
                    })
                }
                for (name in names) {
                    if (kinds[name]!!.none { ok(it) }) { skipped.put(name); continue }
                    when (name) {
                        "weight" -> readAll(client, WeightRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset), it) { put("value", it.weight.inKilograms); put("unit", "kg") }
                        }
                        "height" -> readAll(client, HeightRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset), it) { put("value", it.height.inMeters); put("unit", "m") }
                        }
                        "blood_pressure" -> readAll(client, BloodPressureRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset), it) {
                                put("systolic", it.systolic.inMillimetersOfMercury)
                                put("diastolic", it.diastolic.inMillimetersOfMercury)
                                deviceOf(it)?.let { d -> put("device", d) }
                            }
                        }
                        "blood_glucose" -> readAll(client, BloodGlucoseRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset), it) {
                                put("value", it.level.inMillimolesPerLiter); put("unit", "mmol/L")
                                deviceOf(it)?.let { d -> put("device", d) }
                            }
                        }
                        "heart_rate" -> {
                            if (ok(RestingHeartRateRecord::class)) {
                                readAll(client, RestingHeartRateRecord::class, since).forEach {
                                    add(name, local(it.time, it.zoneOffset), it) { put("value", it.beatsPerMinute); put("resting", true) }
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
                            add(name, local(it.time, it.zoneOffset), it) { put("value", it.percentage.value) }
                        }
                        "respiratory_rate" -> readAll(client, RespiratoryRateRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset), it) { put("value", it.rate) }
                        }
                        "temperature" -> readAll(client, BodyTemperatureRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset), it) { put("value", it.temperature.inCelsius); put("unit", "degC") }
                        }
                        "steps" -> daily(client, since, setOf(StepsRecord.COUNT_TOTAL)) { day, r ->
                            r[StepsRecord.COUNT_TOTAL]?.let { v -> if (v > 0) add(name, day) { put("value", v) } }
                        }
                        "distance" -> daily(client, since, setOf(DistanceRecord.DISTANCE_TOTAL)) { day, r ->
                            r[DistanceRecord.DISTANCE_TOTAL]?.let { v -> if (v.inMeters > 0) add(name, day) { put("value", v.inMeters) } }
                        }
                        "active_calories" -> daily(client, since, setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)) { day, r ->
                            r[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.let { v ->
                                if (v.inKilocalories > 0) add(name, day) { put("value", v.inKilocalories) }
                            }
                        }
                        "hydration" -> daily(client, since, setOf(HydrationRecord.VOLUME_TOTAL)) { day, r ->
                            r[HydrationRecord.VOLUME_TOTAL]?.let { v -> if (v.inLiters > 0) add(name, day) { put("value", v.inLiters) } }
                        }
                        "nutrition" -> daily(
                            client, since,
                            setOf(
                                NutritionRecord.ENERGY_TOTAL, NutritionRecord.PROTEIN_TOTAL,
                                NutritionRecord.TOTAL_CARBOHYDRATE_TOTAL, NutritionRecord.TOTAL_FAT_TOTAL,
                            ),
                        ) { day, r ->
                            r[NutritionRecord.ENERGY_TOTAL]?.let { kcal ->
                                if (kcal.inKilocalories > 0) add(name, day) {
                                    put("value", kcal.inKilocalories)
                                    r[NutritionRecord.PROTEIN_TOTAL]?.let { put("protein", it.inGrams) }
                                    r[NutritionRecord.TOTAL_CARBOHYDRATE_TOTAL]?.let { put("carbs", it.inGrams) }
                                    r[NutritionRecord.TOTAL_FAT_TOTAL]?.let { put("fat", it.inGrams) }
                                }
                            }
                        }
                        "resting_heart_rate" -> {
                            // already sent with heart rate when that kind is chosen too
                            if ("heart_rate" !in names) {
                                readAll(client, RestingHeartRateRecord::class, since).forEach {
                                    add(name, local(it.time, it.zoneOffset), it) { put("value", it.beatsPerMinute) }
                                }
                            }
                        }
                        "hrv" -> {
                            // a watch measures it many times a night: one average a day
                            val days = sortedMapOf<String, MutableList<Double>>()
                            readAll(client, HeartRateVariabilityRmssdRecord::class, since).forEach {
                                val day = local(it.time, it.zoneOffset).substring(0, 10) + "T00:00:00"
                                days.getOrPut(day) { mutableListOf() } += it.heartRateVariabilityMillis
                            }
                            days.forEach { (day, values) -> add(name, day) { put("value", values.average()) } }
                        }
                        "body_fat" -> readAll(client, BodyFatRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset), it) { put("value", it.percentage.value); deviceOf(it)?.let { d -> put("device", d) } }
                        }
                        "vo2_max" -> readAll(client, Vo2MaxRecord::class, since).forEach {
                            add(name, local(it.time, it.zoneOffset), it) { put("value", it.vo2MillilitersPerMinuteKilogram) }
                        }
                        "sleep" -> readAll(client, SleepSessionRecord::class, since).forEach { s ->
                            val stages = mutableMapOf("deep" to 0L, "light" to 0L, "rem" to 0L, "awake" to 0L, "asleep" to 0L)
                            s.stages.forEach { st ->
                                val key = when (st.stage) {
                                    SleepSessionRecord.STAGE_TYPE_DEEP -> "deep"
                                    SleepSessionRecord.STAGE_TYPE_LIGHT -> "light"
                                    SleepSessionRecord.STAGE_TYPE_REM -> "rem"
                                    SleepSessionRecord.STAGE_TYPE_SLEEPING -> "asleep"
                                    SleepSessionRecord.STAGE_TYPE_AWAKE,
                                    SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED,
                                    SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> "awake"
                                    else -> null
                                }
                                if (key != null) stages[key] = stages[key]!! + minutes(st.startTime, st.endTime)
                            }
                            val total = minutes(s.startTime, s.endTime)
                            val asleep = if (s.stages.isEmpty()) total
                                else stages["deep"]!! + stages["light"]!! + stages["rem"]!! + stages["asleep"]!!
                            if (asleep > 0) add(name, local(s.startTime, s.startZoneOffset), s) {
                                put("end", local(s.endTime, s.endZoneOffset))
                                put("value", asleep)
                                put("stages", JSObject().apply {
                                    listOf("deep", "light", "rem", "awake").forEach { k -> put(k, stages[k]!!) }
                                })
                                deviceOf(s)?.let { d -> put("device", d) }
                            }
                        }
                        "exercise" -> readAll(client, ExerciseSessionRecord::class, since).forEach { e ->
                            val mins = minutes(e.startTime, e.endTime)
                            if (mins > 0) add(name, local(e.startTime, e.startZoneOffset), e) {
                                put("end", local(e.endTime, e.endZoneOffset))
                                put("value", mins)
                                put("activity", exerciseNames[e.exerciseType] ?: "other")
                                e.title?.takeIf { it.isNotBlank() }?.let { put("title", it.take(100)) }
                                deviceOf(e)?.let { d -> put("device", d) }
                            }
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
