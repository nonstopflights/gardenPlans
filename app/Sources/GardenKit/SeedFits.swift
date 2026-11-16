import Foundation

// "What fits where" from the seed library (docs/sun-map-build-brief.md 4.7, S3).

extension Seed {
    /// "Genovese basil" style label: the variety when there is one, else the name.
    public var displayName: String { variety.isEmpty ? name : variety }
}

extension Garden {
    /// Crop families in the seed library (seeds on hand or wanted; used-up packets are left
    /// out) that have a sun need, with the beds that suit them for the given hours.
    /// `varieties` lists only the seeds on hand. A crop's height is the tallest of its
    /// seeds and placed plants, and a tall crop only fits beds planned as tall.
    /// Falls back to `cropFits` (the plant list) when the library is empty.
    public func seedFits(hours: [String: Double], needs: [String: SunNeed]) -> [CropFit] {
        let library = seeds.filter { $0.status != .past && !$0.family.isEmpty }
        guard !library.isEmpty else { return cropFits(hours: hours, needs: needs) }
        var families: [String] = []
        for seed in library where !families.contains(seed.family) { families.append(seed.family) }
        let fits: [CropFit] = families.compactMap { family in
            guard let need = needs[family] else { return nil }
            let members = library.filter { $0.family == family }
            let height = (members.compactMap(\.height) + plants.filter { $0.family == family }.compactMap(\.height)).max() ?? .short
            var varieties: [String] = []
            for s in members where s.status == .current && !varieties.contains(s.displayName) { varieties.append(s.displayName) }
            let beds = hours.compactMap { id, h -> (id: String, hours: Double)? in
                guard need.contains(h), let bedHeight = planting.bed(id)?.height, bedHeight >= height else { return nil }
                return (id, h)
            }
            .sorted { $0.hours != $1.hours ? $0.hours > $1.hours : $0.id.localizedStandardCompare($1.id) == .orderedAscending }
            return CropFit(family: family, need: need, height: height, varieties: varieties, beds: beds)
        }
        return fits.sorted {
            if $0.need.min != $1.need.min { return $0.need.min > $1.need.min }
            return $0.family < $1.family
        }
    }
}
