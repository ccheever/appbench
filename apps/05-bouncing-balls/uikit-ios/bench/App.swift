import UIKit

private let PALETTE: [UIColor] = [
    UIColor(red: 0xEF/255.0, green: 0x47/255.0, blue: 0x6F/255.0, alpha: 1),
    UIColor(red: 0xF7/255.0, green: 0x8C/255.0, blue: 0x6B/255.0, alpha: 1),
    UIColor(red: 0xFF/255.0, green: 0xD1/255.0, blue: 0x66/255.0, alpha: 1),
    UIColor(red: 0x06/255.0, green: 0xD6/255.0, blue: 0xA0/255.0, alpha: 1),
    UIColor(red: 0x11/255.0, green: 0x8A/255.0, blue: 0xB2/255.0, alpha: 1),
    UIColor(red: 0x83/255.0, green: 0x38/255.0, blue: 0xEC/255.0, alpha: 1),
    UIColor(red: 0xFF/255.0, green: 0x5C/255.0, blue: 0xA8/255.0, alpha: 1),
    UIColor(red: 0x3A/255.0, green: 0x86/255.0, blue: 0xFF/255.0, alpha: 1),
]

private struct BallState {
    var x: CGFloat
    var y: CGFloat
    var vx: CGFloat
    var vy: CGFloat
    var d: CGFloat
}

private struct LCG {
    var s: UInt32 = 49975
    mutating func next() -> CGFloat {
        s = s &* 1664525 &+ 1013904223
        return CGFloat(s) / 4294967296.0
    }
}

final class BallsViewController: UIViewController {
    private let header = UIView()
    private let titleLabel = UILabel()
    private let arena = UIView()
    private var balls: [BallState] = []
    private var ballViews: [UIView] = []
    private var count: Int = 250
    private var displayLink: CADisplayLink?
    private var lastTs: CFTimeInterval = 0
    private var arenaSize: CGSize = .zero

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.97, green: 0.97, blue: 0.98, alpha: 1)

        if let env = ProcessInfo.processInfo.environment["BENCH_BALLS"], let n = Int(env), n > 0 {
            count = n
        }

        header.backgroundColor = .white
        view.addSubview(header)

        titleLabel.font = .monospacedDigitSystemFont(ofSize: 14, weight: .bold)
        titleLabel.textColor = .label
        header.addSubview(titleLabel)

        let stack = UIStackView()
        stack.axis = .horizontal
        stack.spacing = 6
        stack.distribution = .fillEqually
        for n in [100, 250, 500, 1000, 2000] {
            let b = UIButton(type: .system)
            b.setTitle("\(n)", for: .normal)
            b.titleLabel?.font = .monospacedDigitSystemFont(ofSize: 12, weight: .semibold)
            b.backgroundColor = UIColor(white: 0.93, alpha: 1)
            b.layer.cornerRadius = 6
            b.tag = n
            b.addTarget(self, action: #selector(pickCount(_:)), for: .touchUpInside)
            stack.addArrangedSubview(b)
        }
        stack.tag = 999
        header.addSubview(stack)

        arena.backgroundColor = UIColor(red: 0.97, green: 0.97, blue: 0.98, alpha: 1)
        arena.clipsToBounds = true
        arena.accessibilityIdentifier = "arena"
        view.addSubview(arena)

        let link = CADisplayLink(target: self, selector: #selector(step(_:)))
        if #available(iOS 15.0, *) {
            link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        }
        link.add(to: .main, forMode: .common)
        displayLink = link
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let top = view.safeAreaInsets.top
        let w = view.bounds.width
        let h = view.bounds.height
        header.frame = CGRect(x: 0, y: top, width: w, height: 48)
        titleLabel.frame = CGRect(x: 12, y: 0, width: 130, height: 48)
        if let stack = header.viewWithTag(999) {
            stack.frame = CGRect(x: 144, y: 8, width: max(120, w - 156), height: 32)
        }
        arena.frame = CGRect(x: 0, y: top + 48, width: w, height: max(100, h - top - 48))
        if arena.bounds.size != arenaSize && arena.bounds.width > 10 && arena.bounds.height > 10 {
            arenaSize = arena.bounds.size
            rebuild(count)
        }
    }

    @objc private func pickCount(_ sender: UIButton) {
        count = sender.tag
        rebuild(count)
    }

    private func rebuild(_ n: Int) {
        for v in ballViews { v.removeFromSuperview() }
        ballViews.removeAll(keepingCapacity: true)
        balls.removeAll(keepingCapacity: true)
        titleLabel.text = "UIKit · \(n)"

        var rng = LCG()
        let aw = max(60, arenaSize.width)
        let ah = max(60, arenaSize.height)
        ballViews.reserveCapacity(n)
        balls.reserveCapacity(n)

        for i in 0..<n {
            let d = 28.0 + floor(rng.next() * 24.0)
            let x = rng.next() * max(1, aw - d)
            let y = rng.next() * max(1, ah - d)
            let spd = 90.0 + rng.next() * 170.0
            let ang = rng.next() * 2.0 * .pi
            balls.append(BallState(x: x, y: y, vx: cos(ang) * spd, vy: sin(ang) * spd, d: d))

            let v = UIView(frame: CGRect(x: 0, y: 0, width: d, height: d))
            v.backgroundColor = PALETTE[i & 7]
            v.layer.cornerRadius = d * 0.5
            v.layer.masksToBounds = false
            v.center = CGPoint(x: x + d * 0.5, y: y + d * 0.5)
            if i == 0 { v.accessibilityIdentifier = "ball-0" }
            arena.addSubview(v)
            ballViews.append(v)
        }
        lastTs = 0
    }

    @objc private func step(_ link: CADisplayLink) {
        let now = link.timestamp
        if lastTs == 0 { lastTs = now; return }
        let dt = min(CGFloat(now - lastTs), 0.033)
        lastTs = now
        let aw = arenaSize.width
        let ah = arenaSize.height
        let n = balls.count
        for i in 0..<n {
            var b = balls[i]
            var nx = b.x + b.vx * dt
            var ny = b.y + b.vy * dt
            let maxX = aw - b.d
            let maxY = ah - b.d
            if nx < 0 { nx = 0; b.vx = abs(b.vx) }
            else if nx > maxX { nx = maxX; b.vx = -abs(b.vx) }
            if ny < 0 { ny = 0; b.vy = abs(b.vy) }
            else if ny > maxY { ny = maxY; b.vy = -abs(b.vy) }
            b.x = nx
            b.y = ny
            balls[i] = b
            ballViews[i].center = CGPoint(x: nx + b.d * 0.5, y: ny + b.d * 0.5)
        }
    }
}

@objc(SceneDelegate)
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: ws)
        w.rootViewController = BallsViewController()
        w.makeKeyAndVisible()
        window = w
    }
}

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ app: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: "Default", sessionRole: s.role)
        c.delegateClass = SceneDelegate.self
        return c
    }
}
