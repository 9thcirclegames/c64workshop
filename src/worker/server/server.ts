
import fs from 'fs';
import path from 'path';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { WorkerBuildStep, WorkerFileUpdate } from '../../common/workertypes';
import { ServerBuildEnv, TOOLS, findBestTool } from './buildenv';
import { createC1541Router } from './c1541';
import { WorkspaceService, createWorkspaceRouter } from './workspaces';

/*
## Tool Server (not yet used)

```sh
npm run server
xattr -dr com.apple.quarantine llvm-mos/bin/* # macOS only
curl http://localhost:3009/test
go to: http://localhost:8000/?platform=c64&file=hello.c&tool=llvm-mos
```
*/

////////////////////

const APP_ROOT = path.resolve(process.env['C64WS_APP_ROOT'] || process.cwd());
const EXAMPLES_ROOT = path.resolve(APP_ROOT, process.env['C64WS_EXAMPLES_DIR'] || 'examples');
const WORKSPACES_ROOT = path.resolve(APP_ROOT, process.env['C64WS_WORKSPACES_DIR'] || 'workspaces');

const app = express();

app.use('/tools/c1541', createC1541Router());
app.use(express.json({ limit: '8mb' }));

const workspaceService = new WorkspaceService({
    examplesRoot: EXAMPLES_ROOT,
    workspacesRoot: WORKSPACES_ROOT,
});

app.use('/api/workspaces', createWorkspaceRouter(workspaceService));

// Keep the legacy build/info CORS behavior without exposing workspace data.
app.use(cors());

app.get('/info', (req: Request, res: Response) => {
    // send a list of supported tools
    res.json({ tools: TOOLS });
});

app.get('/test1', async (req: Request, res: Response, next) => {
    // quick test of the build
    try {
        const updates: WorkerFileUpdate[] = [{ path: 'test.c', data: 'int main() { return 0; }' }];
        const buildStep: WorkerBuildStep = { tool: 'llvm-mos', platform: 'c64', files: ['test.c'] };
        const env = new ServerBuildEnv(SERVER_ROOT, 'test', TOOLS[0]);
        const result = await env.compileAndLink(buildStep, updates);
        res.json(result);
    } catch (err) {
        return next(err);
    }
});

app.get('/test2', async (req: Request, res: Response, next) => {
    // quick test of the build
    try {
        const updates: WorkerFileUpdate[] = [{ path: 'test.c', data: 'int main() { return 0; }' }];
        const buildStep: WorkerBuildStep = { tool: 'oscar64', platform: 'c64', files: ['test.c'] };
        const env = new ServerBuildEnv(SERVER_ROOT, 'test', TOOLS[1]);
        const result = await env.compileAndLink(buildStep, updates);
        res.json(result);
    } catch (err) {
        return next(err);
    }
});

app.post('/build', async (req: Request, res: Response, next) => {
    try {
        const updates: WorkerFileUpdate[] = req.body.updates;
        const buildStep: WorkerBuildStep = req.body.buildStep;
        const sessionID = req.body.sessionID;
        const bestTool = findBestTool(buildStep);
        const env = new ServerBuildEnv(SERVER_ROOT, sessionID, bestTool);
        const result = await env.compileAndLink(buildStep, updates);
        res.json(result);
    } catch (err) {
        return next(err);
    }
});

// Catch errors
app.use((err: Error, req: Request, res: Response, next: Function) => {
    console.error(err.stack);
    res.status(500).send('Something broke!');
});

// Start the server
const port = Number(process.env.SERVER_PORT || process.env.PASEO_PORT || process.env.PORT || 3009);

/*{
    origin: [`http://localhost:${port}`, 'http://localhost:8000']
}));*/

const SERVER_ROOT = process.env['C64WS_SERVER_ROOT'] || process.env['_8BITWS_SERVER_ROOT'] || path.resolve('./server-root');
const SESSION_ROOT = path.join(SERVER_ROOT, 'sessions');
if (!fs.existsSync(SESSION_ROOT)) {
    fs.mkdirSync(SESSION_ROOT, { recursive: true });
}
process.chdir(SESSION_ROOT);

const host = process.env.C64WS_SERVER_HOST || '127.0.0.1';
app.listen(port, host);
