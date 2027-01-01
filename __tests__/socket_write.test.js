import { expect, jest, test } from '@jest/globals';
import { Buffer } from 'buffer';

jest.mock('../src/Globals', () => {
    const { EventEmitter } = require('events');
    const emitter = new EventEmitter();
    const originalAddListener = emitter.addListener.bind(emitter);
    // @ts-ignore
    emitter.addListener = (event, listener) => {
        originalAddListener(event, listener);
        return { remove: () => emitter.removeListener(event, listener) };
    };

    let idCounter = 1000;
    return {
        __esModule: true,
        nativeEventEmitter: emitter,
        getNextId: () => idCounter++,
    };
});

import net from '../src/index';
import { nativeEventEmitter } from '../src/Globals';
import { NativeModules } from 'react-native';

const Sockets = NativeModules.TcpSockets;

function createConnectedSocket() {
    const socket = net.createConnection({ port: 1234, host: '127.0.0.1' }, () => {});
    // @ts-ignore
    const id = socket._id;
    nativeEventEmitter.emit('connect', {
        id,
        connection: {
            localAddress: '127.0.0.1',
            localPort: 1234,
            remoteAddress: '127.0.0.1',
            remotePort: 1234,
            remoteFamily: 'IPv4',
        },
    });
    return { id, socket };
}

test('write passes well-formed base64 strings to native untouched', () => {
    const { id, socket } = createConnectedSocket();
    Sockets.write.mockClear();

    socket.write('YQ==', 'base64');
    socket.write('YWI=', 'base64');
    socket.write('YWJj', 'base64');
    socket.write('SGVsbG8=', 'base64');

    expect(Sockets.write).toHaveBeenNthCalledWith(1, id, 'YQ==', 0);
    expect(Sockets.write).toHaveBeenNthCalledWith(2, id, 'YWI=', 1);
    expect(Sockets.write).toHaveBeenNthCalledWith(3, id, 'YWJj', 2);
    expect(Sockets.write).toHaveBeenNthCalledWith(4, id, 'SGVsbG8=', 3);
    expect(socket.bytesWritten).toBe(11);
});

test('write normalizes non-canonical base64 strings before sending to native', () => {
    const { id, socket } = createConnectedSocket();
    Sockets.write.mockClear();

    socket.write('SGVs\nbG8=', 'base64');
    socket.write('SGVsbG8', 'base64');
    socket.write('!!!', 'base64');

    expect(Sockets.write).toHaveBeenNthCalledWith(1, id, 'SGVsbG8=', 0);
    expect(Sockets.write).toHaveBeenNthCalledWith(2, id, 'SGVsbG8=', 1);
    expect(Sockets.write).toHaveBeenNthCalledWith(3, id, '', 2);
    expect(socket.bytesWritten).toBe(10);
});

test('write keeps encoding utf8 strings and buffers to base64', () => {
    const { id, socket } = createConnectedSocket();
    Sockets.write.mockClear();

    socket.write('hello');
    socket.write(Buffer.from('world'));

    expect(Sockets.write).toHaveBeenNthCalledWith(1, id, 'aGVsbG8=', 0);
    expect(Sockets.write).toHaveBeenNthCalledWith(2, id, 'd29ybGQ=', 1);
    expect(socket.bytesWritten).toBe(10);
});

test('write accounts for decoded base64 bytes in buffer size and drain', () => {
    const { id, socket } = createConnectedSocket();
    Sockets.write.mockClear();
    const cb = jest.fn();
    const payload = Buffer.alloc(socket.writableHighWaterMark).toString('base64');

    expect(socket.write(payload, 'base64', cb)).toBe(false);
    expect(Sockets.write).toHaveBeenCalledWith(id, payload, 0);
    expect(socket.bytesWritten).toBe(socket.writableHighWaterMark);
    expect(socket.writableNeedDrain).toBe(true);

    nativeEventEmitter.emit('written', { id, msgId: 0 });

    expect(socket.writableNeedDrain).toBe(false);
    expect(cb).toHaveBeenCalledWith();
});
