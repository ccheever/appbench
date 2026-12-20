import UIKit
import Metal
import MetalKit
import simd

private let SHADER_SRC = """
#include <metal_stdlib>
using namespace metal;

struct VertexIn {
    float3 pos [[attribute(0)]];
    float3 norm [[attribute(1)]];
};

struct InstanceData {
    float3 offset;
    float wx;
    float3 color;
    float wy;
};

struct Uniforms {
    float4x4 viewProj;
    float time;
    float pad0;
    float pad1;
    float pad2;
};

struct VertexOut {
    float4 pos [[position]];
    float3 normal;
    float3 color;
};

static float3x3 rotXY(float ax, float ay) {
    float cx = cos(ax), sx = sin(ax);
    float cy = cos(ay), sy = sin(ay);
    float3x3 rx = float3x3(float3(1, 0, 0), float3(0, cx, sx), float3(0, -sx, cx));
    float3x3 ry = float3x3(float3(cy, 0, -sy), float3(0, 1, 0), float3(sy, 0, cy));
    return ry * rx;
}

vertex VertexOut vs_main(
    VertexIn in [[stage_in]],
    constant Uniforms& u [[buffer(1)]],
    constant InstanceData* inst [[buffer(2)]],
    uint iid [[instance_id]]
) {
    InstanceData d = inst[iid];
    float3x3 r = rotXY(u.time * d.wx, u.time * d.wy);
    float3 worldPos = r * in.pos + d.offset;
    float3 worldNorm = normalize(r * in.norm);
    VertexOut out;
    out.pos = u.viewProj * float4(worldPos, 1.0);
    out.normal = worldNorm;
    out.color = d.color;
    return out;
}

fragment float4 fs_main(VertexOut in [[stage_in]]) {
    float3 L = normalize(float3(0.5, 0.8, -0.6));
    float ndl = max(dot(normalize(in.normal), L), 0.0);
    float3 lit = in.color * (0.25 + 0.75 * ndl);
    return float4(lit, 1.0);
}
"""

private struct Vertex {
    var pos: SIMD3<Float>
    var norm: SIMD3<Float>
}

private struct InstanceData {
    var offset: SIMD3<Float>
    var wx: Float
    var color: SIMD3<Float>
    var wy: Float
}

private struct Uniforms {
    var viewProj: simd_float4x4
    var time: Float
    var pad0: Float = 0
    var pad1: Float = 0
    var pad2: Float = 0
}

private let PALETTE: [SIMD3<Float>] = [
    SIMD3(0xEF/255.0, 0x47/255.0, 0x6F/255.0),
    SIMD3(0xF7/255.0, 0x8C/255.0, 0x6B/255.0),
    SIMD3(0xFF/255.0, 0xD1/255.0, 0x66/255.0),
    SIMD3(0x06/255.0, 0xD6/255.0, 0xA0/255.0),
    SIMD3(0x11/255.0, 0x8A/255.0, 0xB2/255.0),
    SIMD3(0x83/255.0, 0x38/255.0, 0xEC/255.0),
    SIMD3(0xFF/255.0, 0x5C/255.0, 0xA8/255.0),
    SIMD3(0x3A/255.0, 0x86/255.0, 0xFF/255.0),
]

private func makeCubeVertices() -> [Vertex] {
    let faces: [(SIMD3<Float>, [SIMD3<Float>])] = [
        (SIMD3(0, 0, 1),  [SIMD3(-0.5,-0.5, 0.5), SIMD3( 0.5,-0.5, 0.5), SIMD3( 0.5, 0.5, 0.5), SIMD3(-0.5, 0.5, 0.5)]),
        (SIMD3(0, 0,-1),  [SIMD3( 0.5,-0.5,-0.5), SIMD3(-0.5,-0.5,-0.5), SIMD3(-0.5, 0.5,-0.5), SIMD3( 0.5, 0.5,-0.5)]),
        (SIMD3(1, 0, 0),  [SIMD3( 0.5,-0.5, 0.5), SIMD3( 0.5,-0.5,-0.5), SIMD3( 0.5, 0.5,-0.5), SIMD3( 0.5, 0.5, 0.5)]),
        (SIMD3(-1, 0, 0), [SIMD3(-0.5,-0.5,-0.5), SIMD3(-0.5,-0.5, 0.5), SIMD3(-0.5, 0.5, 0.5), SIMD3(-0.5, 0.5,-0.5)]),
        (SIMD3(0, 1, 0),  [SIMD3(-0.5, 0.5, 0.5), SIMD3( 0.5, 0.5, 0.5), SIMD3( 0.5, 0.5,-0.5), SIMD3(-0.5, 0.5,-0.5)]),
        (SIMD3(0,-1, 0),  [SIMD3(-0.5,-0.5,-0.5), SIMD3( 0.5,-0.5,-0.5), SIMD3( 0.5,-0.5, 0.5), SIMD3(-0.5,-0.5, 0.5)]),
    ]
    var out: [Vertex] = []
    for (n, q) in faces {
        out.append(Vertex(pos: q[0], norm: n))
        out.append(Vertex(pos: q[1], norm: n))
        out.append(Vertex(pos: q[2], norm: n))
        out.append(Vertex(pos: q[0], norm: n))
        out.append(Vertex(pos: q[2], norm: n))
        out.append(Vertex(pos: q[3], norm: n))
    }
    return out
}

private func perspective(fovY: Float, aspect: Float, near: Float, far: Float) -> simd_float4x4 {
    let y = 1.0 / tan(fovY * 0.5)
    let x = y / max(0.1, aspect)
    let z = far / (far - near)
    return simd_float4x4(
        SIMD4(x, 0, 0, 0),
        SIMD4(0, y, 0, 0),
        SIMD4(0, 0, z, 1),
        SIMD4(0, 0, -near * z, 0)
    )
}

private func translation(_ t: SIMD3<Float>) -> simd_float4x4 {
    var m = matrix_identity_float4x4
    m.columns.3 = SIMD4(t.x, t.y, t.z, 1)
    return m
}

final class CubesViewController: UIViewController, MTKViewDelegate {
    private var mtkView: MTKView!
    private var device: MTLDevice!
    private var queue: MTLCommandQueue!
    private var pipeline: MTLRenderPipelineState!
    private var depthState: MTLDepthStencilState!
    private var vertexBuffer: MTLBuffer!
    private var instanceBuffer: MTLBuffer!
    private var count: Int = 1000
    private var startTs: CFTimeInterval = CACurrentMediaTime()
    private let header = UIView()
    private let titleLabel = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.05, green: 0.07, blue: 0.11, alpha: 1)
        if let env = ProcessInfo.processInfo.environment["BENCH_CUBES"], let n = Int(env), n > 0 {
            count = n
        }

        device = MTLCreateSystemDefaultDevice()!
        queue = device.makeCommandQueue()!

        mtkView = MTKView(frame: view.bounds, device: device)
        mtkView.colorPixelFormat = .bgra8Unorm
        mtkView.depthStencilPixelFormat = .depth32Float
        mtkView.clearColor = MTLClearColor(red: 0.05, green: 0.07, blue: 0.11, alpha: 1)
        mtkView.preferredFramesPerSecond = 120
        mtkView.delegate = self
        mtkView.accessibilityIdentifier = "cubes-canvas"
        view.addSubview(mtkView)

        let lib = try! device.makeLibrary(source: SHADER_SRC, options: nil)
        let vd = MTLVertexDescriptor()
        vd.attributes[0].format = .float3
        vd.attributes[0].offset = 0
        vd.attributes[0].bufferIndex = 0
        vd.attributes[1].format = .float3
        vd.attributes[1].offset = MemoryLayout<SIMD3<Float>>.stride
        vd.attributes[1].bufferIndex = 0
        vd.layouts[0].stride = MemoryLayout<Vertex>.stride

        let pd = MTLRenderPipelineDescriptor()
        pd.vertexFunction = lib.makeFunction(name: "vs_main")
        pd.fragmentFunction = lib.makeFunction(name: "fs_main")
        pd.vertexDescriptor = vd
        pd.colorAttachments[0].pixelFormat = mtkView.colorPixelFormat
        pd.depthAttachmentPixelFormat = mtkView.depthStencilPixelFormat
        pipeline = try! device.makeRenderPipelineState(descriptor: pd)

        let dsd = MTLDepthStencilDescriptor()
        dsd.depthCompareFunction = .less
        dsd.isDepthWriteEnabled = true
        depthState = device.makeDepthStencilState(descriptor: dsd)!

        let verts = makeCubeVertices()
        vertexBuffer = device.makeBuffer(bytes: verts, length: verts.count * MemoryLayout<Vertex>.stride, options: [])!

        header.backgroundColor = UIColor(white: 0.08, alpha: 0.88)
        view.addSubview(header)
        titleLabel.font = .monospacedDigitSystemFont(ofSize: 13, weight: .bold)
        titleLabel.textColor = .white
        header.addSubview(titleLabel)

        let stack = UIStackView()
        stack.axis = .horizontal
        stack.spacing = 6
        stack.distribution = .fillEqually
        for n in [250, 1000, 2500, 5000] {
            let b = UIButton(type: .system)
            b.setTitle("\(n)", for: .normal)
            b.setTitleColor(.white, for: .normal)
            b.titleLabel?.font = .monospacedDigitSystemFont(ofSize: 12, weight: .semibold)
            b.backgroundColor = UIColor(white: 0.22, alpha: 1)
            b.layer.cornerRadius = 6
            b.tag = n
            b.addTarget(self, action: #selector(pickCount(_:)), for: .touchUpInside)
            stack.addArrangedSubview(b)
        }
        stack.tag = 999
        header.addSubview(stack)

        rebuild(count)
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let top = view.safeAreaInsets.top
        let w = view.bounds.width
        let h = view.bounds.height
        header.frame = CGRect(x: 0, y: top, width: w, height: 48)
        titleLabel.frame = CGRect(x: 12, y: 0, width: 155, height: 48)
        if let stack = header.viewWithTag(999) {
            stack.frame = CGRect(x: 170, y: 8, width: max(120, w - 182), height: 32)
        }
        mtkView.frame = CGRect(x: 0, y: top + 48, width: w, height: max(100, h - top - 48))
    }

    @objc private func pickCount(_ sender: UIButton) {
        rebuild(sender.tag)
    }

    private func rebuild(_ n: Int) {
        count = n
        titleLabel.text = "UIKit Metal · \(n)"
        let side = max(1, Int(ceil(cbrt(Double(n)))))
        let half = Float(side - 1) * 0.5
        let spacing: Float = 2.4
        var data: [InstanceData] = []
        data.reserveCapacity(n)
        for i in 0..<n {
            let gx = i % side
            let gy = (i / side) % side
            let gz = i / (side * side)
            let off = SIMD3<Float>((Float(gx) - half) * spacing, (Float(gy) - half) * spacing, (Float(gz) - half) * spacing)
            let wx: Float = 0.6 + Float(i % 7) * 0.17
            let wy: Float = 0.8 + Float(i % 5) * 0.21
            data.append(InstanceData(offset: off, wx: wx, color: PALETTE[i & 7], wy: wy))
        }
        instanceBuffer = device.makeBuffer(bytes: data, length: data.count * MemoryLayout<InstanceData>.stride, options: [])!
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

    func draw(in view: MTKView) {
        guard let rpd = view.currentRenderPassDescriptor,
              let drawable = view.currentDrawable,
              let cb = queue.makeCommandBuffer(),
              let enc = cb.makeRenderCommandEncoder(descriptor: rpd) else { return }

        let side = Float(max(1, Int(ceil(cbrt(Double(count))))))
        let camDist = side * 2.4 * 1.45 + 6.0
        let aspect = Float(view.drawableSize.width / max(1, view.drawableSize.height))
        let proj = perspective(fovY: 50.0 * .pi / 180.0, aspect: aspect, near: 0.1, far: 500.0)
        let t = Float(CACurrentMediaTime() - startTs)
        let camAngle = t * 0.25
        let cy = cos(camAngle), sy = sin(camAngle)
        let rotCam = simd_float4x4(
            SIMD4(cy, 0, -sy, 0),
            SIMD4(0, 1, 0, 0),
            SIMD4(sy, 0, cy, 0),
            SIMD4(0, 0, 0, 1)
        )
        var u = Uniforms(viewProj: proj * translation(SIMD3(0, 0, camDist)) * rotCam, time: t)

        enc.setRenderPipelineState(pipeline)
        enc.setDepthStencilState(depthState)
        enc.setCullMode(.back)
        enc.setVertexBuffer(vertexBuffer, offset: 0, index: 0)
        enc.setVertexBytes(&u, length: MemoryLayout<Uniforms>.stride, index: 1)
        enc.setVertexBuffer(instanceBuffer, offset: 0, index: 2)
        enc.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 36, instanceCount: count)
        enc.endEncoding()
        cb.present(drawable)
        cb.commit()
    }
}

@objc(SceneDelegate)
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: ws)
        w.rootViewController = CubesViewController()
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
