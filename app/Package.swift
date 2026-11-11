// swift-tools-version: 6.0
import PackageDescription

// GardenKit is the shared, UI-free layer: it reads the data contract in /data
// (manifest + JSON files + schemas). The Mac app uses it today; a future iOS
// app can use the same library unchanged. A web app reads /data directly.
let package = Package(
    name: "Garden",
    platforms: [.macOS("27.0"), .iOS(.v18)],
    products: [
        .library(name: "GardenKit", targets: ["GardenKit"]),
        .executable(name: "GardenMac", targets: ["GardenMac"]),
    ],
    targets: [
        .target(
            name: "GardenKit",
            resources: [.copy("Resources/data")]
        ),
        .executableTarget(
            name: "GardenMac",
            dependencies: ["GardenKit"]
        ),
        .testTarget(
            name: "GardenKitTests",
            dependencies: ["GardenKit"],
            resources: [.copy("Fixtures")]
        ),
    ]
)
