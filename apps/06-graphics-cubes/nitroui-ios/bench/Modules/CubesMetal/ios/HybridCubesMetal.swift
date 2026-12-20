internal import NitroModules
internal import NitroUIRenderer
internal import UIKit
internal import Metal
internal import MetalKit
internal import simd

private let SHADER_SRC = """
#include <metal_stdlib>
using namespace metal;
struct VertexIn { float3 pos [[attribute(0)]]; float3 norm [[attribute(1)]]; };
struct InstanceData { float3 offset; float wx; float3 color; float wy; };
struct Uniforms { float4x4 viewProj; float time; float p0; float p1; float p2; };
struct VertexOut { float4 pos [[position]]; float3 normal; float3 color; };
static float3x3 rotXY(float ax, float ay) {
    float cx = cos(ax), sx = sin(ax), cy = cos(ay), sy = sin(ay);
    float3x3 rx = float3x3(float3(1,0,0), float3(0,cx,sx), float3(0,-sx,cx));
    float3x3 ry = float3x3(float3(cy,0,-sy), float3(0,1,0), float3(sy,0,cy));
    return ry * rx;
}
vertex VertexOut vs_main(VertexIn in [[stage_in]], constant Uniforms& u [[buffer(1)]], constant InstanceData* inst [[buffer(2)]], uint iid [[instance_id]]) {
    InstanceData d = inst[iid];
    float3x3 r = rotXY(u.time * d.wx, u.time * d.wy);
    VertexOut out;
    out.pos = u.viewProj * float4(r * in.pos + d.offset, 1.0);
    out.normal = normalize(r * in.norm);
    out.color = d.color;
    return out;
}
fragment float4 fs_main(VertexOut in [[stage_in]]) {
    float3 L = normalize(float3(0.5, 0.8, -0.6));
    float ndl = max(dot(normalize(in.normal), L), 0.0);
    return float4(in.color * (0.25 + 0.75 * ndl), 1.0);
}
"""

private struct CubeVertex { var pos: SIMD3<Float>; var norm: SIMD3<Float> }
private struct CubeInstance { var offset: SIMD3<Float>; var wx: Float; var color: SIMD3<Float>; var wy: Float }
private struct CubeUniforms { var viewProj: simd_float4x4; var time: Float; var p0: Float = 0; var p1: Float = 0; var p2: Float = 0 }

private let CUBE_PALETTE: [SIMD3<Float>] = [
    SIMD3(0xEF/255.0, 0x47/255.0, 0x6F/255.0), SIMD3(0xF7/255.0, 0x8C/255.0, 0x6B/255.0),
    SIMD3(0xFF/255.0, 0xD1/255.0, 0x66/255.0), SIMD3(0x06/255.0, 0xD6/255.0, 0xA0/255.0),
    SIMD3(0x11/255.0, 0x8A/255.0, 0xB2/255.0), SIMD3(0x83/255.0, 0x38/255.0, 0xEC/255.0),
    SIMD3(0xFF/255.0, 0x5C/255.0, 0xA8/255.0), SIMD3(0x3A/255.0, 0x86/255.0, 0xFF/255.0),
]

final class CubesMTKView: MTKView, MTKViewDelegate {
    private let mtlDevice: MTLDevice
    private let queue: MTLCommandQueue
    private let pipeline: MTLRenderPipelineState
    private let depthState: MTLDepthStencilState
    private let vertexBuffer: MTLBuffer
    private var instanceBuffer: MTLBuffer!
    private var count: Int = 0
    private let startTs = CACurrentMediaTime()

    init() {
        let dev = MTLCreateSystemDefaultDevice()!
        mtlDevice = dev
        queue = dev.makeCommandQueue()!
        let lib = try! dev.makeLibrary(source: SHADER_SRC, options: nil)
        let vd = MTLVertexDescriptor()
        vd.attributes[0].format = .float3; vd.attributes[0].offset = 0; vd.attributes[0].bufferIndex = 0
        vd.attributes[1].format = .float3; vd.attributes[1].offset = MemoryLayout<SIMD3<Float>>.stride; vd.attributes[1].bufferIndex = 0
        vd.layouts[0].stride = MemoryLayout<CubeVertex>.stride
        let pd = MTLRenderPipelineDescriptor()
        pd.vertexFunction = lib.makeFunction(name: "vs_main")
        pd.fragmentFunction = lib.makeFunction(name: "fs_main")
        pd.vertexDescriptor = vd
        pd.colorAttachments[0].pixelFormat = .bgra8Unorm
        pd.depthAttachmentPixelFormat = .depth32Float
        pipeline = try! dev.makeRenderPipelineState(descriptor: pd)
        let dsd = MTLDepthStencilDescriptor()
        dsd.depthCompareFunction = .less; dsd.isDepthWriteEnabled = true
        depthState = dev.makeDepthStencilState(descriptor: dsd)!

        let faces: [(SIMD3<Float>, [SIMD3<Float>])] = [
            (SIMD3(0,0,1),  [SIMD3(-0.5,-0.5,0.5), SIMD3(0.5,-0.5,0.5), SIMD3(0.5,0.5,0.5), SIMD3(-0.5,0.5,0.5)]),
            (SIMD3(0,0,-1), [SIMD3(0.5,-0.5,-0.5), SIMD3(-0.5,-0.5,-0.5), SIMD3(-0.5,0.5,-0.5), SIMD3(0.5,0.5,-0.5)]),
            (SIMD3(1,0,0),  [SIMD3(0.5,-0.5,0.5), SIMD3(0.5,-0.5,-0.5), SIMD3(0.5,0.5,-0.5), SIMD3(0.5,0.5,0.5)]),
            (SIMD3(-1,0,0), [SIMD3(-0.5,-0.5,-0.5), SIMD3(-0.5,-0.5,0.5), SIMD3(-0.5,0.5,0.5), SIMD3(-0.5,0.5,-0.5)]),
            (SIMD3(0,1,0),  [SIMD3(-0.5,0.5,0.5), SIMD3(0.5,0.5,0.5), SIMD3(0.5,0.5,-0.5), SIMD3(-0.5,0.5,-0.5)]),
            (SIMD3(0,-1,0), [SIMD3(-0.5,-0.5,-0.5), SIMD3(0.5,-0.5,-0.5), SIMD3(0.5,-0.5,0.5), SIMD3(-0.5,-0.5,0.5)]),
        ]
        var verts: [CubeVertex] = []
        for (n, q) in faces {
            verts.append(CubeVertex(pos: q[0], norm: n)); verts.append(CubeVertex(pos: q[1], norm: n)); verts.append(CubeVertex(pos: q[2], norm: n))
            verts.append(CubeVertex(pos: q[0], norm: n)); verts.append(CubeVertex(pos: q[2], norm: n)); verts.append(CubeVertex(pos: q[3], norm: n))
        }
        vertexBuffer = dev.makeBuffer(bytes: verts, length: verts.count * MemoryLayout<CubeVertex>.stride, options: [])!
        super.init(frame: .zero, device: dev)
        colorPixelFormat = .bgra8Unorm
        depthStencilPixelFormat = .depth32Float
        clearColor = MTLClearColor(red: 0.05, green: 0.07, blue: 0.11, alpha: 1)
        preferredFramesPerSecond = 120
        delegate = self
        let initN = ProcessInfo.processInfo.environment["BENCH_CUBES"].flatMap { Int($0) } ?? 1000
        setCount(initN)
    }

    required init(coder: NSCoder) { fatalError() }

    func setCount(_ n: Int) {
        let clamped = max(1, n)
        guard clamped != count else { return }
        count = clamped
        let side = max(1, Int(ceil(cbrt(Double(clamped)))))
        let half = Float(side - 1) * 0.5
        var data: [CubeInstance] = []
        data.reserveCapacity(clamped)
        for i in 0..<clamped {
            let gx = i % side, gy = (i / side) % side, gz = i / (side * side)
            let off = SIMD3<Float>((Float(gx) - half) * 2.4, (Float(gy) - half) * 2.4, (Float(gz) - half) * 2.4)
            data.append(CubeInstance(offset: off, wx: 0.6 + Float(i % 7) * 0.17, color: CUBE_PALETTE[i & 7], wy: 0.8 + Float(i % 5) * 0.21))
        }
        instanceBuffer = mtlDevice.makeBuffer(bytes: data, length: data.count * MemoryLayout<CubeInstance>.stride, options: [])!
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

    func draw(in view: MTKView) {
        guard let rpd = view.currentRenderPassDescriptor, let drawable = view.currentDrawable,
              let cb = queue.makeCommandBuffer(), let enc = cb.makeRenderCommandEncoder(descriptor: rpd) else { return }
        let side = Float(max(1, Int(ceil(cbrt(Double(count))))))
        let camDist = side * 2.4 * 1.45 + 6.0
        let aspect = Float(view.drawableSize.width / max(1, view.drawableSize.height))
        let y: Float = 1.0 / tan(Float(50.0) * Float.pi / 360.0)
        let x: Float = y / max(Float(0.1), aspect)
        let z: Float = 500.0 / 499.9
        let proj = simd_float4x4(SIMD4(x,0,0,0), SIMD4(0,y,0,0), SIMD4(0,0,z,1), SIMD4(0,0,-0.1*z,0))
        let t = Float(CACurrentMediaTime() - startTs)
        let cy = cos(t * 0.25), sy = sin(t * 0.25)
        let rotCam = simd_float4x4(SIMD4(cy,0,-sy,0), SIMD4(0,1,0,0), SIMD4(sy,0,cy,0), SIMD4(0,0,0,1))
        var trans = matrix_identity_float4x4; trans.columns.3 = SIMD4(0, 0, camDist, 1)
        var u = CubeUniforms(viewProj: proj * trans * rotCam, time: t)
        enc.setRenderPipelineState(pipeline)
        enc.setDepthStencilState(depthState)
        enc.setCullMode(.back)
        enc.setVertexBuffer(vertexBuffer, offset: 0, index: 0)
        enc.setVertexBytes(&u, length: MemoryLayout<CubeUniforms>.stride, index: 1)
        enc.setVertexBuffer(instanceBuffer, offset: 0, index: 2)
        enc.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 36, instanceCount: count)
        enc.endEncoding()
        cb.present(drawable)
        cb.commit()
    }
}

final class HybridCubesMetal: HybridCubesMetalSpec {
    typealias AllowedChildrenType = any View
    let view = CubesMTKView()
    let layoutNode = LayoutNode()
    var parentReference: (any HybridViewSpec)?
    var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

    var cubeCount: Double = 1000 {
        didSet {
            if ProcessInfo.processInfo.environment["BENCH_CUBES"] == nil {
                view.setCount(Int(cubeCount))
            }
        }
    }
}
