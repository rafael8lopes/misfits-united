import { vi } from 'vitest';

// Only audio tests opt into the real mixer.
vi.mock('./audio/mixer');
