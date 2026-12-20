import { root, useState } from '@lynx-js/react';

function App() {
  const [count, setCount] = useState(0);
  return (
    <view style={{ display: 'flex', flexDirection: 'column', padding: '24px' }}>
      <text style={{ fontSize: '20px' }}>Lynx Probe: {count}</text>
      <view data-testid="btn" bindtap={() => setCount((c) => c + 1)}>
        <text>Tap +1</text>
      </view>
    </view>
  );
}

root.render(<App />);
