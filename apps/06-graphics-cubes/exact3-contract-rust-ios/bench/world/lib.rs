//! Parameterized 3D Instanced Cubes Metal/WebGPU World (AppBench 06-graphics-cubes).
//! Reads `BENCH_CUBES` env var on startup (default 1,000, supports 250..250,000+) and
//! accepts `"set:<N>"` commands via `postMessage(cmd, "world")`.
#![forbid(unsafe_code)]

use exact_game_2d::{Atlas, Sprite, Sprites};
use exact_game_core::math::{Pose, Vec2};
use exact_game_core::{
    components, data, Camera, Data, Game, Identity, Input, Lens, Present, Read, Registration,
    Settings, Sim, Transform, ViewTick, World,
};
use exact_game_host::{Format, Frame, Handle, Refusal, Texture};
#[cfg(not(target_arch = "wasm32"))]
use exact_game_hosted::{FrameOverlay, HostedWorld};
use exact_game_render_core::{Renderer as CoreRenderer, Selection, ShaderKeys};
#[cfg(not(target_arch = "wasm32"))]
use exact_game_session::{Origin as SessionOrigin, Renderer, Session};
use exact_gpu_device::{
    self as d, Binding, BindingKind, BindingLayout, BindingResource, Buffer, BufferDesc,
    BufferUsage, ByteRange, Capabilities, ColorAttachment, ColorLoad, ColorTarget, Command,
    Compare, Cull, DepthAttachment, DepthLoad, DepthState, FrontFace, IndexFormat, PassDesc,
    PipelineDesc, PipelineLayout, RenderPipeline, SampleCount, Scalar, ShaderKey, ShaderModule,
    Size, Span, Stages, StencilState, Store, TextureDesc, TextureUsage, TextureView, Topology,
    VertexAttribute, VertexFormat, VertexLayout, VertexStep,
};

pub const IDENTITY: Identity = Identity {
    logic: 0xC0BE_5001,
    content: 1,
};
pub const SEED: u64 = 49975;
pub const CMD_TOPIC: &str = "cubes.cmd";
pub const HZ: u16 = 120;

#[cfg(not(exact_baked_shaders))]
pub const CUBES_WGSL: &str = include_str!("cubes.wgsl");

const HANDLE_BASE: u32 = 0x2400_0000;

const PALETTE: [[f32; 3]; 8] = [
    [0xEF as f32 / 255.0, 0x47 as f32 / 255.0, 0x6F as f32 / 255.0],
    [0xF7 as f32 / 255.0, 0x8C as f32 / 255.0, 0x6B as f32 / 255.0],
    [0xFF as f32 / 255.0, 0xD1 as f32 / 255.0, 0x66 as f32 / 255.0],
    [0x06 as f32 / 255.0, 0xD6 as f32 / 255.0, 0xA0 as f32 / 255.0],
    [0x11 as f32 / 255.0, 0x8A as f32 / 255.0, 0xB2 as f32 / 255.0],
    [0x83 as f32 / 255.0, 0x38 as f32 / 255.0, 0xEC as f32 / 255.0],
    [0xFF as f32 / 255.0, 0x5C as f32 / 255.0, 0xA8 as f32 / 255.0],
    [0x3A as f32 / 255.0, 0x86 as f32 / 255.0, 0xFF as f32 / 255.0],
];

#[derive(Clone, Copy, Debug, PartialEq, Data)]
pub struct Args {
    pub initial_cubes: u32,
}

impl Default for Args {
    fn default() -> Self {
        let n = std::env::var("BENCH_CUBES")
            .ok()
            .and_then(|s| s.parse::<u32>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(1000);
        Self { initial_cubes: n }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Data)]
pub struct CubesState {
    pub count: u32,
    pub ticks: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Data)]
pub struct DummyMarker;

components! {
    saved: [DummyMarker],
    resources: [CubesState],
}

pub struct CubesGame;

impl Game for CubesGame {
    type Args = Args;

    fn registration() -> Registration {
        Registration::new()
            .hz(HZ as u32)
            .list(list())
            .list(exact_game_2d::list())
    }

    fn setup(w: &mut World, args: &Args) {
        w.insert_resource(CubesState {
            count: args.initial_cubes.max(1),
            ticks: 0,
        });
        w.spawn((DummyMarker, Transform(Pose::IDENTITY)));
    }

    fn tick(w: &mut World, input: &Input, _args: &Args) {
        let mut st = *w.resource::<CubesState>();
        for msg in input.messages() {
            if msg.topic == CMD_TOPIC {
                if let Ok(s) = msg.value::<String>() {
                    if let Some(rest) = s.trim().strip_prefix("set:") {
                        if let Ok(n) = rest.trim().parse::<u32>() {
                            if n > 0 {
                                st.count = n;
                            }
                        }
                    }
                }
            }
        }
        st.ticks = st.ticks.wrapping_add(1);
        *w.resource_mut::<CubesState>() = st;
    }

    fn present(read: &Read, out: &mut Present, _settings: &Settings) {
        out.each::<DummyMarker>(read, |_, _, dst| {
            dst.look(Sprite::cell(0, Vec2::new(20.0, 20.0)).tint([13, 18, 28, 255]));
        });
    }

    fn view(_read: &Read, view: &mut ViewTick) {
        view.camera(Camera::new(Pose::IDENTITY, Lens::orthographic(2.0)));
    }
}

pub fn producers(renderer: &mut CoreRenderer) {
    let atlas = Atlas::new([4, 4], [1, 1], vec![255u8; 4 * 4 * 4]);
    renderer.add(Sprites::new(atlas));
}

pub fn parse_post(
    _origin: exact_game_host::Origin,
    body: &str,
) -> Result<exact_game_core::Inbound, Refusal> {
    Ok(exact_game_core::Inbound {
        topic: CMD_TOPIC.into(),
        payload: data::encode(&body.trim().to_string()),
    })
}

pub fn cubes_selection() -> Selection {
    Selection {
        name: "cubes-bench.mesh".into(),
        words: vec![1],
    }
}

pub fn cube_vertex_layout() -> VertexLayout {
    VertexLayout {
        stride: 24,
        step: VertexStep::Vertex,
        attributes: vec![
            VertexAttribute {
                format: VertexFormat::Float32x3,
                offset: 0,
                location: 0,
            },
            VertexAttribute {
                format: VertexFormat::Float32x3,
                offset: 12,
                location: 1,
            },
        ],
    }
}

fn push_bytes(frame: &mut Frame, data: &[u8]) -> ByteRange {
    let offset = frame.bytes.len() as u32;
    frame.bytes.extend_from_slice(data);
    ByteRange {
        offset,
        length: data.len() as u32,
    }
}

fn make_cube_mesh() -> (Vec<u8>, Vec<u8>) {
    let faces: [([f32; 3], [[f32; 3]; 4]); 6] = [
        ([0.0, 0.0, 1.0],  [[-0.5,-0.5, 0.5], [ 0.5,-0.5, 0.5], [ 0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]]),
        ([0.0, 0.0,-1.0],  [[ 0.5,-0.5,-0.5], [-0.5,-0.5,-0.5], [-0.5, 0.5,-0.5], [ 0.5, 0.5,-0.5]]),
        ([1.0, 0.0, 0.0],  [[ 0.5,-0.5, 0.5], [ 0.5,-0.5,-0.5], [ 0.5, 0.5,-0.5], [ 0.5, 0.5, 0.5]]),
        ([-1.0,0.0, 0.0],  [[-0.5,-0.5,-0.5], [-0.5,-0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5,-0.5]]),
        ([0.0, 1.0, 0.0],  [[-0.5, 0.5, 0.5], [ 0.5, 0.5, 0.5], [ 0.5, 0.5,-0.5], [-0.5, 0.5,-0.5]]),
        ([0.0,-1.0, 0.0],  [[-0.5,-0.5,-0.5], [ 0.5,-0.5,-0.5], [ 0.5,-0.5, 0.5], [-0.5,-0.5, 0.5]]),
    ];
    let mut vb = Vec::with_capacity(24 * 24);
    let mut ib = Vec::with_capacity(36 * 2);
    for (fi, (n, q)) in faces.iter().enumerate() {
        let base = (fi * 4) as u16;
        for p in q {
            for v in p { vb.extend_from_slice(&v.to_le_bytes()); }
            for v in n { vb.extend_from_slice(&v.to_le_bytes()); }
        }
        for idx in [base, base + 1, base + 2, base, base + 2, base + 3] {
            ib.extend_from_slice(&idx.to_le_bytes());
        }
    }
    (vb, ib)
}

fn make_instances(n: u32) -> Vec<u8> {
    let side = ((n as f64).cbrt().ceil().max(1.0)) as u32;
    let half = (side as f32 - 1.0) * 0.5;
    let mut out = Vec::with_capacity(n as usize * 32);
    for i in 0..n {
        let gx = (i % side) as f32;
        let gy = ((i / side) % side) as f32;
        let gz = (i / (side * side)) as f32;
        let ox = (gx - half) * 2.4;
        let oy = (gy - half) * 2.4;
        let oz = (gz - half) * 2.4;
        let wx = 0.6 + (i % 7) as f32 * 0.17;
        let wy = 0.8 + (i % 5) as f32 * 0.21;
        let col = PALETTE[(i & 7) as usize];
        for v in [ox, oy, oz, wx, col[0], col[1], col[2], wy] {
            out.extend_from_slice(&v.to_le_bytes());
        }
    }
    out
}

fn mul4(a: [f32; 16], b: [f32; 16]) -> [f32; 16] {
    let mut out = [0.0f32; 16];
    for c in 0..4 {
        for r in 0..4 {
            out[c * 4 + r] = a[r] * b[c * 4]
                + a[4 + r] * b[c * 4 + 1]
                + a[8 + r] * b[c * 4 + 2]
                + a[12 + r] * b[c * 4 + 3];
        }
    }
    out
}

fn view_proj(aspect: f32, cam_dist: f32, t: f32) -> [f32; 16] {
    let fov_y = 50.0_f32.to_radians();
    let y = 1.0 / (fov_y * 0.5).tan();
    let x = y / aspect.max(0.1);
    let near = 0.1_f32;
    let far = 2000.0_f32;
    let z = -near / (far - near);
    let proj = [
        x, 0.0, 0.0, 0.0,
        0.0, y, 0.0, 0.0,
        0.0, 0.0, z, 1.0,
        0.0, 0.0, far * near / (far - near), 0.0,
    ];
    let ang = t * 0.25;
    let (sy, cy) = ang.sin_cos();
    let rot_cam = [
        cy, 0.0, -sy, 0.0,
        0.0, 1.0, 0.0, 0.0,
        sy, 0.0, cy, 0.0,
        0.0, 0.0, 0.0, 1.0,
    ];
    let trans = [
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        0.0, 0.0, cam_dist, 1.0,
    ];
    mul4(proj, mul4(trans, rot_cam))
}

#[cfg(not(target_arch = "wasm32"))]
struct CubesOverlay {
    format: Format,
    generation: u32,
    shader_key: Option<ShaderKey>,
    initialized_gen: u32,
    uploaded_count: u32,
    depth_pixels: [u32; 2],
    next_id: u32,
    vb: Option<Handle<Buffer>>,
    ib: Option<Handle<Buffer>>,
    ub: Option<Handle<Buffer>>,
    inst_buf: Option<Handle<Buffer>>,
    bgl: Option<Handle<d::BindGroupLayout>>,
    bg: Option<Handle<d::BindGroup>>,
    pl: Option<Handle<PipelineLayout>>,
    pipe: Option<Handle<RenderPipeline>>,
    depth_tex: Option<Handle<Texture>>,
    depth_view: Option<Handle<TextureView>>,
    pic_view: Option<(Handle<Texture>, Handle<TextureView>)>,
}

#[cfg(not(target_arch = "wasm32"))]
impl CubesOverlay {
    fn new() -> Self {
        Self {
            format: Format::Bgra8Unorm,
            generation: 0,
            shader_key: None,
            initialized_gen: 0,
            uploaded_count: 0,
            depth_pixels: [0, 0],
            next_id: HANDLE_BASE,
            vb: None, ib: None, ub: None, inst_buf: None,
            bgl: None, bg: None, pl: None, pipe: None,
            depth_tex: None, depth_view: None, pic_view: None,
        }
    }

    fn alloc<T>(&mut self) -> Handle<T> {
        let id = self.next_id;
        self.next_id += 1;
        Handle::new(id, self.generation)
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl FrameOverlay for CubesOverlay {
    fn on_shaders(
        &mut self,
        format: Format,
        generation: u32,
        keys: Option<&ShaderKeys>,
    ) -> Result<(), Refusal> {
        self.format = format;
        self.generation = generation;
        self.shader_key = keys.and_then(|k| k.0.get(&cubes_selection()).map(|row| row.key));
        Ok(())
    }

    fn on_frame(
        &mut self,
        sim: &Sim,
        picture: Handle<Texture>,
        pixels: [u32; 2],
        generation: u32,
        format: Format,
        frame: &mut Frame,
    ) -> Result<(), Refusal> {
        self.format = format;
        let st = *sim.world().resource::<CubesState>();
        let count = st.count.max(1);
        let t = st.ticks as f32 / HZ as f32;

        if self.initialized_gen != generation {
            self.generation = generation;
            self.initialized_gen = generation;
            self.uploaded_count = 0;
            self.depth_pixels = [0, 0];
            self.pic_view = None;
            self.bg = None;
            self.inst_buf = None;
            self.depth_tex = None;
            self.depth_view = None;

            let (vb_bytes, ib_bytes) = make_cube_mesh();
            let vb = self.alloc::<Buffer>();
            let ib = self.alloc::<Buffer>();
            let ub = self.alloc::<Buffer>();
            let shader = self.alloc::<ShaderModule>();
            let bgl = self.alloc::<d::BindGroupLayout>();
            let pl = self.alloc::<PipelineLayout>();
            let pipe = self.alloc::<RenderPipeline>();

            let vb_range = push_bytes(frame, &vb_bytes);
            let ib_range = push_bytes(frame, &ib_bytes);
            frame.commands.push(Command::CreateBuffer(vb, BufferDesc { size: vb_bytes.len() as u64, usage: BufferUsage::VERTEX | BufferUsage::COPY_DST }));
            frame.commands.push(Command::WriteBuffer { buffer: vb, offset: 0, bytes: vb_range });
            frame.commands.push(Command::CreateBuffer(ib, BufferDesc { size: ib_bytes.len() as u64, usage: BufferUsage::INDEX | BufferUsage::COPY_DST }));
            frame.commands.push(Command::WriteBuffer { buffer: ib, offset: 0, bytes: ib_range });
            frame.commands.push(Command::CreateBuffer(ub, BufferDesc { size: 80, usage: BufferUsage::UNIFORM | BufferUsage::COPY_DST }));

            #[cfg(not(exact_baked_shaders))]
            {
                if let Some(key) = self.shader_key {
                    frame.commands.push(Command::CreateBakedShaderModule(shader, key, Capabilities::default()));
                } else {
                    let src = push_bytes(frame, CUBES_WGSL.as_bytes());
                    frame.commands.push(Command::CreateShaderModule(shader, src, Capabilities::default()));
                }
            }
            #[cfg(exact_baked_shaders)]
            {
                let key = self.shader_key.ok_or_else(|| Refusal("missing baked cubes shader".into()))?;
                frame.commands.push(Command::CreateBakedShaderModule(shader, key, Capabilities::default()));
            }

            frame.commands.push(Command::CreateBindGroupLayout(bgl, vec![
                BindingLayout { binding: 0, visibility: Stages::Vertex, kind: BindingKind::Uniform },
                BindingLayout { binding: 1, visibility: Stages::Vertex, kind: BindingKind::StorageRead },
            ]));
            frame.commands.push(Command::CreatePipelineLayout(pl, vec![bgl]));
            let vs_entry = push_bytes(frame, b"vs_main");
            let fs_entry = push_bytes(frame, b"fs_main");
            frame.commands.push(Command::CreateRenderPipeline(pipe, PipelineDesc {
                layout: pl,
                shader,
                vertex_entry: vs_entry,
                fragment_entry: Some(fs_entry),
                vertices: vec![VertexLayout {
                    stride: 24,
                    step: VertexStep::Vertex,
                    attributes: vec![
                        VertexAttribute { format: VertexFormat::Float32x3, offset: 0, location: 0 },
                        VertexAttribute { format: VertexFormat::Float32x3, offset: 12, location: 1 },
                    ],
                }],
                targets: vec![ColorTarget { format: self.format, blend: None, write_mask: 15 }],
                depth: Some(DepthState {
                    format: Format::Depth32Float,
                    write: true,
                    compare: Compare::GreaterEqual,
                    stencil: StencilState::default(),
                    bias_constant: 0,
                    bias_slope: Scalar(0.0f32.to_bits()),
                }),
                topology: Topology::TriangleList,
                strip_index: None,
                samples: SampleCount::One,
                cull: Cull::Back,
                front: FrontFace::Ccw,
            }));

            self.vb = Some(vb);
            self.ib = Some(ib);
            self.ub = Some(ub);
            self.bgl = Some(bgl);
            self.pl = Some(pl);
            self.pipe = Some(pipe);
        }

        if self.uploaded_count != count {
            if let Some(old_bg) = self.bg.take() {
                frame.commands.push(Command::Destroy(d::Kind::BindGroup, Handle::new(old_bg.index, old_bg.generation)));
            }
            if let Some(old_ib) = self.inst_buf.take() {
                frame.commands.push(Command::Destroy(d::Kind::Buffer, Handle::new(old_ib.index, old_ib.generation)));
            }
            let inst_bytes = make_instances(count);
            let inst_buf = self.alloc::<Buffer>();
            let bg = self.alloc::<d::BindGroup>();
            let inst_range = push_bytes(frame, &inst_bytes);
            frame.commands.push(Command::CreateBuffer(inst_buf, BufferDesc {
                size: inst_bytes.len() as u64,
                usage: BufferUsage::STORAGE | BufferUsage::COPY_DST,
            }));
            frame.commands.push(Command::WriteBuffer { buffer: inst_buf, offset: 0, bytes: inst_range });
            frame.commands.push(Command::CreateBindGroup(bg, self.bgl.unwrap(), vec![
                Binding { binding: 0, resource: BindingResource::Buffer(self.ub.unwrap(), 0, 80) },
                Binding { binding: 1, resource: BindingResource::Buffer(inst_buf, 0, inst_bytes.len() as u64) },
            ]));
            self.inst_buf = Some(inst_buf);
            self.bg = Some(bg);
            self.uploaded_count = count;
        }

        if self.depth_pixels != pixels && pixels[0] > 0 && pixels[1] > 0 {
            if let Some(v) = self.depth_view.take() {
                frame.commands.push(Command::Destroy(d::Kind::TextureView, Handle::new(v.index, v.generation)));
            }
            if let Some(t) = self.depth_tex.take() {
                frame.commands.push(Command::Destroy(d::Kind::Texture, Handle::new(t.index, t.generation)));
            }
            let dtex = self.alloc::<Texture>();
            let dview = self.alloc::<TextureView>();
            frame.commands.push(Command::CreateTexture(dtex, TextureDesc {
                size: Size { width: pixels[0], height: pixels[1] },
                format: Format::Depth32Float,
                usage: TextureUsage::RENDER_ATTACHMENT,
                samples: SampleCount::One,
                layers: 0,
            }));
            frame.commands.push(Command::CreateTextureView(dview, dtex));
            self.depth_tex = Some(dtex);
            self.depth_view = Some(dview);
            self.depth_pixels = pixels;
        }

        let pic_view = match self.pic_view {
            Some((tex, view)) if tex == picture => view,
            _ => {
                if let Some((_, old)) = self.pic_view.take() {
                    frame.commands.push(Command::Destroy(d::Kind::TextureView, Handle::new(old.index, old.generation)));
                }
                let v = self.alloc::<TextureView>();
                frame.commands.push(Command::CreateTextureView(v, picture));
                self.pic_view = Some((picture, v));
                v
            }
        };

        let side = (count as f64).cbrt().ceil().max(1.0) as f32;
        let cam_dist = side * 2.4 * 1.45 + 6.0;
        let aspect = pixels[0] as f32 / pixels[1].max(1) as f32;
        let vp = view_proj(aspect, cam_dist, t);
        let mut u_bytes = Vec::with_capacity(80);
        for v in vp { u_bytes.extend_from_slice(&v.to_le_bytes()); }
        for v in [t, 0.0f32, 0.0f32, 0.0f32] { u_bytes.extend_from_slice(&v.to_le_bytes()); }
        let u_range = push_bytes(frame, &u_bytes);
        frame.commands.push(Command::WriteBuffer { buffer: self.ub.unwrap(), offset: 0, bytes: u_range });

        frame.commands.push(Command::BeginRenderPass(PassDesc {
            colors: vec![ColorAttachment {
                view: pic_view,
                resolve: None,
                load: ColorLoad::Clear([
                    Scalar(0.05f32.to_bits()),
                    Scalar(0.07f32.to_bits()),
                    Scalar(0.11f32.to_bits()),
                    Scalar(1.0f32.to_bits()),
                ]),
                store: Store::Store,
            }],
            depth: self.depth_view.map(|dv| DepthAttachment {
                view: dv,
                load: DepthLoad::Clear(Scalar(0.0f32.to_bits())),
                store: Store::Discard,
            }),
            reads: vec![],
            pass: 0,
        }));
        frame.commands.push(Command::SetPipeline(self.pipe.unwrap()));
        frame.commands.push(Command::SetBindGroup(0, self.bg.unwrap()));
        frame.commands.push(Command::SetVertexBuffer(0, self.vb.unwrap(), 0, 24 * 24));
        frame.commands.push(Command::SetIndexBuffer(self.ib.unwrap(), IndexFormat::Uint16, 0, 36 * 2));
        frame.commands.push(Command::DrawIndexed(
            Span { start: 0, end: 36 },
            0,
            Span { start: 0, end: count },
        ));
        frame.commands.push(Command::EndRenderPass);
        Ok(())
    }

    fn wants_continuous_frames(&self) -> bool {
        true
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub fn hosted_with_bundle_for(
    args: Args,
    bundle: Option<&[u8]>,
    capabilities: Capabilities,
) -> Result<HostedWorld, Refusal> {
    let mut session = Session::new(0, 0);
    if bundle.is_some() {
        session.record_shader_selections().map_err(Refusal)?;
    }
    session
        .make_with(
            || {
                Ok(SessionOrigin::of::<CubesGame>(
                    IDENTITY,
                    data::encode(&args),
                    SEED,
                    producers,
                ))
            },
            move |generation, lifetime| Renderer::new(capabilities, generation, lifetime),
        )
        .map_err(|why| Refusal(why.to_string()))?;

    let mut last_count = 0u32;
    Ok(HostedWorld::new(session, bundle.map(<[u8]>::to_vec))?
        .with_posts(parse_post)
        .with_frame_overlay(CubesOverlay::new())
        .with_record(move |sim| {
            let st = *sim.world().resource::<CubesState>();
            if st.count != last_count {
                last_count = st.count;
                Some(format!(r#"{{"count":{}}}"#, st.count))
            } else {
                None
            }
        }))
}

#[cfg(not(any(target_arch = "wasm32", target_os = "android")))]
pub fn apple_world(
    _args: &str,
    kept: Option<&[u8]>,
    at: exact_game_host::WallTime,
    sides: exact_apple_world::Sides,
) -> Result<exact_game_host::Made<exact_apple_world::AppleDeviceEvent>, exact_game_host::Refusal> {
    let hosted = hosted_with_bundle_for(Args::default(), sides.shaders, sides.capabilities)?;
    exact_apple_world::RenderedWorld::from_hosted(hosted, sides, kept, at)
}
