import SwiftUI

private let PALETTE: [Color] = [
    Color(red: 0xEF/255.0, green: 0x47/255.0, blue: 0x6F/255.0),
    Color(red: 0xF7/255.0, green: 0x8C/255.0, blue: 0x6B/255.0),
    Color(red: 0xFF/255.0, green: 0xD1/255.0, blue: 0x66/255.0),
    Color(red: 0x06/255.0, green: 0xD6/255.0, blue: 0xA0/255.0),
    Color(red: 0x11/255.0, green: 0x8A/255.0, blue: 0xB2/255.0),
    Color(red: 0x83/255.0, green: 0x38/255.0, blue: 0xEC/255.0),
    Color(red: 0xFF/255.0, green: 0x5C/255.0, blue: 0xA8/255.0),
    Color(red: 0x3A/255.0, green: 0x86/255.0, blue: 0xFF/255.0),
]

private struct Ball: Identifiable {
    let id: Int
    var x: CGFloat
    var y: CGFloat
    var vx: CGFloat
    var vy: CGFloat
    let d: CGFloat
    let colorIndex: Int
}

private struct LCG {
    var s: UInt32 = 49975
    mutating func next() -> CGFloat {
        s = s &* 1664525 &+ 1013904223
        return CGFloat(s) / 4294967296.0
    }
}

private final class Engine: ObservableObject {
    @Published var balls: [Ball] = []
    var count: Int = 250
    var arenaSize: CGSize = .zero
    private var lastDate: Date?

    init() {
        if let env = ProcessInfo.processInfo.environment["BENCH_BALLS"], let n = Int(env), n > 0 {
            count = n
        }
    }

    func rebuild(_ n: Int, size: CGSize) {
        count = n
        arenaSize = size
        var rng = LCG()
        let aw = max(60, size.width)
        let ah = max(60, size.height)
        var arr: [Ball] = []
        arr.reserveCapacity(n)
        for i in 0..<n {
            let d = 28.0 + floor(rng.next() * 24.0)
            let x = rng.next() * max(1, aw - d)
            let y = rng.next() * max(1, ah - d)
            let spd = 90.0 + rng.next() * 170.0
            let ang = rng.next() * 2.0 * .pi
            arr.append(Ball(id: i, x: x, y: y, vx: cos(ang) * spd, vy: sin(ang) * spd, d: d, colorIndex: i & 7))
        }
        balls = arr
        lastDate = nil
    }

    func step(_ date: Date) {
        guard let prev = lastDate else { lastDate = date; return }
        let dt = min(CGFloat(date.timeIntervalSince(prev)), 0.033)
        lastDate = date
        let aw = arenaSize.width
        let ah = arenaSize.height
        guard aw > 10 && ah > 10 else { return }
        for i in balls.indices {
            var nx = balls[i].x + balls[i].vx * dt
            var ny = balls[i].y + balls[i].vy * dt
            let d = balls[i].d
            if nx < 0 { nx = 0; balls[i].vx = abs(balls[i].vx) }
            else if nx > aw - d { nx = aw - d; balls[i].vx = -abs(balls[i].vx) }
            if ny < 0 { ny = 0; balls[i].vy = abs(balls[i].vy) }
            else if ny > ah - d { ny = ah - d; balls[i].vy = -abs(balls[i].vy) }
            balls[i].x = nx
            balls[i].y = ny
        }
    }
}

struct ContentView: View {
    @StateObject private var engine = Engine()

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                Text("SwiftUI · \(engine.count)")
                    .font(.system(size: 14, weight: .bold).monospacedDigit())
                    .frame(width: 120, alignment: .leading)
                ForEach([100, 250, 500, 1000, 2000], id: \.self) { n in
                    Button("\(n)") {
                        engine.rebuild(n, size: engine.arenaSize)
                    }
                    .font(.system(size: 12, weight: .semibold).monospacedDigit())
                    .frame(maxWidth: .infinity, minHeight: 32)
                    .background(Color(white: 0.93))
                    .cornerRadius(6)
                }
            }
            .padding(.horizontal, 12)
            .frame(height: 48)
            .background(Color.white)

            GeometryReader { geo in
                TimelineView(.animation) { timeline in
                    ZStack(alignment: .topLeading) {
                        ForEach(engine.balls) { b in
                            Circle()
                                .fill(PALETTE[b.colorIndex])
                                .frame(width: b.d, height: b.d)
                                .offset(x: b.x, y: b.y)
                        }
                    }
                    .frame(width: geo.size.width, height: geo.size.height, alignment: .topLeading)
                    .clipped()
                    .background(Color(red: 0.97, green: 0.97, blue: 0.98))
                    .accessibilityIdentifier("arena")
                    .onChange(of: timeline.date) { _, newDate in
                        engine.step(newDate)
                    }
                }
                .onAppear {
                    engine.rebuild(engine.count, size: geo.size)
                }
                .onChange(of: geo.size) { _, newSize in
                    if newSize.width > 10 && newSize.height > 10 {
                        engine.rebuild(engine.count, size: newSize)
                    }
                }
            }
        }
    }
}

@main
struct BallsSwiftUIApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
