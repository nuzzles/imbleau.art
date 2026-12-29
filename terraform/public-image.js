// Only forward canonical, public image requests. Never forward viewer credentials.
function handler(event) {
    var request = event.request
    var query = request.querystring
    var clean = {}
    if (request.uri === "/today.jpg") {
        var keys = ["year", "month", "day"]
        if (!query.year && !query.month && !query.day) {
            // CloudFront includes the UTC day in the cache key even across midnight.
            var now = new Date()
            clean.year = { value: String(now.getUTCFullYear()) }
            clean.month = { value: String(now.getUTCMonth() + 1) }
            clean.day = { value: String(now.getUTCDate()) }
        } else {
            for (var i = 0; i < keys.length; i++) {
                var part = query[keys[i]]
                if (!part || part.multiValue || !/^[0-9]{1,4}$/.test(part.value)) return { statusCode: 400 }
                clean[keys[i]] = { value: String(Number(part.value)) }
            }
        }
        if (query.size) {
            if (query.size.multiValue || !/^(360|720|1200)$/.test(query.size.value)) return { statusCode: 400 }
            clean.size = query.size
        }
    } else if (/^\/gallery\/[a-f0-9-]{36}\/preview$/.test(request.uri)) {
        if (query.size) {
            if (query.size.multiValue || !/^(360|720|1200|1920)$/.test(query.size.value)) return { statusCode: 400 }
            clean.size = query.size
        } else if (query.thumbnail) {
            if (query.thumbnail.multiValue || !/^(true|false)$/.test(query.thumbnail.value)) return { statusCode: 400 }
            if (query.thumbnail.value === "true") clean.thumbnail = query.thumbnail
        }
    } else {
        return { statusCode: 404 }
    }
    request.querystring = clean
    return request
}
