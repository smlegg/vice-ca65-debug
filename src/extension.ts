import * as vscode from 'vscode';
import { ContinuedEvent, InitializedEvent, InvalidatedEvent, LoggingDebugSession, OutputEvent, StoppedEvent, TerminatedEvent, ThreadEvent, Variable } from '@vscode/debugadapter';
import { DebugProtocol } from '@vscode/debugprotocol';
import { DebugInfo } from './DebugInfo.js';
import { ViceMonitor } from './ViceMonitor.js';
import { ValueFormat, ViceValue  } from './ViceValue.js';
import { parseExpression, Expression } from './ExpressionParser.js';
import { disassemble } from './Disassemble.js';
import * as fs from 'fs';
import { CPUHistoryProvider, ResolvedCPUHistory } from './CPUHistory.js';

interface ViceCa65LaunchRequestArguments extends DebugProtocol.LaunchRequestArguments
{
	program: string;
	debugInfo: string
}

interface VariableRef
{
	name: string;
	data: number[];
	address: number;
	format: ValueFormat;
};

var DEFAULT_VALUE_FORMAT: ValueFormat = ValueFormat.Default;

function valueFormat(format: ValueFormat): ValueFormat
{
	return (format === ValueFormat.Default) ? DEFAULT_VALUE_FORMAT : format;
}

function updateDefaultValueFormat()
{
	const configuration = vscode.workspace.getConfiguration('vice-ca65-debug');
	switch (configuration.get('defaultValueFormat'))
	{
		case "decimal": DEFAULT_VALUE_FORMAT = ValueFormat.Decimal; break;
		case "hexadecimal": DEFAULT_VALUE_FORMAT = ValueFormat.Hexadecimal; break;
		default: DEFAULT_VALUE_FORMAT = ValueFormat.Default; break;
	}

	if (vscode.debug.activeDebugSession)
	{
		vscode.debug.activeDebugSession.customRequest("invalidated");
	}
}

class ViceCa65DebugSession extends LoggingDebugSession
{
	private debugInfo: DebugInfo | null = null;
	private vice: ViceMonitor | null = null;
	private breakpointsBySource: {[ source: string]: number[]} = {};
	private dataBreakpoints: number[] = [];
	private variableRefs: VariableRef[] = [];
	private variableRefsByName: {[ source: string]: number} = {};
	private nextVariableRef: number = 2;
	private dataRefs: Expression[] = [];
	private temporaryDataRefs: Expression[] = [];
	private tracepoints: {[ breakpoint: number]: string} = {};

	public constructor()
	{
		super();
	}

	protected override initializeRequest(response: DebugProtocol.InitializeResponse, args: DebugProtocol.InitializeRequestArguments): void
	{
		if (response.body)
		{
			response.body.supportsTerminateRequest = true;
			response.body.supportsRestartRequest = true;
			response.body.supportsSetVariable = true;
			response.body.supportsSetExpression = true;
			response.body.supportsConditionalBreakpoints = true;
			response.body.supportsEvaluateForHovers = true;
			response.body.supportsDataBreakpoints = true;
			response.body.supportsDataBreakpointBytes = true;
			response.body.supportsGotoTargetsRequest = true;
			response.body.supportsLogPoints = true;
			response.body.supportsReadMemoryRequest = true;
			response.body.supportsWriteMemoryRequest = true;
			response.body.supportsDisassembleRequest = true;
		}
		this.sendResponse(response);
	}

	protected override async launchRequest(response: DebugProtocol.LaunchResponse, args: ViceCa65LaunchRequestArguments, request?: DebugProtocol.Request): Promise<void>
	{
		if (args.debugInfo)
		{
			this.debugInfo = new DebugInfo(args.debugInfo);
		}

		this.vice = new ViceMonitor();
		this.vice.on('breakpoint', async (breakpoint: number) =>
		{
			if (breakpoint in this.tracepoints)
			{
				const tracepointMessage = this.tracepoints[breakpoint];
				var message: string = "";

				var start = 0;
				while (start < tracepointMessage.length)
				{
					var nextExpression = tracepointMessage.indexOf("{", start);
					var endExpression = -1;

					if (nextExpression >= 0)
					{
						endExpression = tracepointMessage.indexOf("}", nextExpression + 1);
					}

					if (endExpression >= 0)
					{
						message += tracepointMessage.substring(start, nextExpression);

						const expr = await parseExpression(tracepointMessage.substring(nextExpression + 1, endExpression), this.debugInfo, this.vice);

						let bits = ((expr.value > 65535) || (expr.value < -32768)) ? 32 : (((expr.value > 255) || (expr.value < -128)) ? 16 :8);
						message += new ViceValue(expr.value, bits).toString(valueFormat(expr.format));

						start = endExpression + 1;
					} else
					{
						message += tracepointMessage.substring(start);
						start = tracepointMessage.length;
					}
				}
				message += "\n";

				this.sendEvent(new OutputEvent(message, "console"));
			} else
			{
				this.sendEvent(new StoppedEvent("breakpoint", 1));
			}
		});
		this.vice.on('resumed', () =>
		{
			this.variableRefs = [];
			this.variableRefsByName = {};
			this.nextVariableRef = 2;
			this.temporaryDataRefs = [];
		});
		this.vice.on('terminated', () =>
		{
			this.sendEvent(new TerminatedEvent());
		});
		this.vice.on('stopped', () =>
		{
			this.sendEvent(new StoppedEvent("step", 1));
		});
		this.vice.on('resumed', () =>
		{
			this.sendEvent(new ContinuedEvent(1));
		});
		this.vice.on('jammed', () =>
		{
			this.sendEvent(new StoppedEvent("exception", 1));
		});

		await this.vice.start(args.program);

		this.sendEvent(new InitializedEvent());
		this.sendEvent(new ThreadEvent("started", 1));
		this.sendResponse(response);
	}

	protected override async restartRequest(response: DebugProtocol.RestartResponse, args: DebugProtocol.RestartArguments, request?: DebugProtocol.Request): Promise<void>
	{
		if (args.arguments)
		{
			const viceArgs = args.arguments as ViceCa65LaunchRequestArguments;
			this.vice?.restart(viceArgs.program);
			this.sendEvent(new ContinuedEvent(1));
			this.sendResponse(response);
		}
	}

	protected override async terminateRequest(response: DebugProtocol.TerminateResponse, args: DebugProtocol.TerminateArguments, request?: DebugProtocol.Request): Promise<void>
	{
		await this.vice?.stop();
		this.sendEvent(new TerminatedEvent());
		this.vice = null;
		this.sendResponse(response);
	}

	protected override async pauseRequest(response: DebugProtocol.PauseResponse, args: DebugProtocol.PauseArguments, request?: DebugProtocol.Request): Promise<void>
	{
		await this.vice?.pause();
		this.sendEvent(new StoppedEvent("paused", 1));
		this.sendResponse(response);
	}

	protected override async continueRequest(response: DebugProtocol.ContinueResponse, args: DebugProtocol.ContinueArguments, request?: DebugProtocol.Request): Promise<void>
	{
		await this.vice?.resume();
		this.sendEvent(new ContinuedEvent(1));
		this.sendResponse(response);
	}

	protected override threadsRequest(response: DebugProtocol.ThreadsResponse, request?: DebugProtocol.Request): void
	{
		response.body = { threads: [{ id: 1, name: "Main" }]};
		this.sendResponse(response);
	}

	protected override stackTraceRequest(response: DebugProtocol.StackTraceResponse, args: DebugProtocol.StackTraceArguments, request?: DebugProtocol.Request): void
	{
		const sourceLocation = this.debugInfo?.sourceLocation(this.vice?.pc() ?? 0);
		const name = sourceLocation ? `${sourceLocation.fileName}, line ${sourceLocation.line}` : (this.vice?.pc().toString(16) ?? "(unknown)");
		const source: DebugProtocol.Source | undefined = sourceLocation ? {
			name: sourceLocation.fileName,
			path: this.convertDebuggerPathToClient(sourceLocation.fileName)
		} : undefined;

		response.body = {
			stackFrames: [
				{
					id: 1,
					name: name,
					source: source,
					line: sourceLocation?.line ?? 0,
					column: 0,
					instructionPointerReference: this.vice?.pc().toString()
				},
				{
					id: 69,
					name: "<unknown>",
					line: 0,
					column: 0
				}
			],
			totalFrames: 2
		};
		this.sendResponse(response);
	}

	protected override scopesRequest(response: DebugProtocol.ScopesResponse, args: DebugProtocol.ScopesArguments, request?: DebugProtocol.Request): void
	{
		response.body = {
			scopes: [
				{
					name: "Registers",
					presentationHint: "registers",
					variablesReference: 1,
					expensive: false
				}
			]
		};
		this.sendResponse(response);
	}

	protected override variablesRequest(response: DebugProtocol.VariablesResponse, args: DebugProtocol.VariablesArguments, request?: DebugProtocol.Request): void
	{
		if (args.variablesReference === 1)
		{
			const registers = this.vice?.registers();
			if (registers)
			{
				let variables: Variable[] = [];
				for (const r of registers)
				{
					variables.push({
						name: r.name,
						value: r.value.toString(valueFormat(ValueFormat.Default)),
						variablesReference: 0
					});
				}
				response.body = { variables: variables };
			}
		} else {
			const data = this.variableRefs[args.variablesReference].data;
			const start = args.start ?? 0;
			const count = args.count ?? data.length;

			let variables: Variable[] = [];
			for (let i = 0; i < count; i++)
			{
				variables.push({
					name: `${i}`,
					value: new ViceValue(data[start + i], 8).toString(valueFormat(this.variableRefs[args.variablesReference].format)),
					variablesReference: 0
				});
			}
			response.body = { variables: variables };
		}
		this.sendResponse(response);
	}

	protected override async setVariableRequest(response: DebugProtocol.SetVariableResponse, args: DebugProtocol.SetVariableArguments, request?: DebugProtocol.Request): Promise<void>
	{
		const newValue = ViceValue.fromString(args.value);
		if (args.variablesReference === 1)
		{
			await this.vice?.setRegister(args.name, newValue.value);

			const newRegisters = this.vice?.registers();
			if (newRegisters)
			{
				const registerIndex = newRegisters?.findIndex((x) => x.name === args.name);

				response.body = {
					value: newRegisters[registerIndex].value.toString(valueFormat(ValueFormat.Default)),
				};

				this.sendResponse(response);
			}
		} else {
			const index = parseInt(args.name);
			const address = this.variableRefs[args.variablesReference].address;
			let data = this.variableRefs[args.variablesReference].data;
			data[index] = newValue.value;
			await this.vice?.writeMemory(address, data);
			data = await this.vice?.readMemory(address, data.length) ?? [];
			this.variableRefs[args.variablesReference].data = data;

			response.body = {
				value: new ViceValue(data[index], 8).toString(valueFormat(ValueFormat.Default))
			};

			this.sendResponse(response);
		}
	}

	protected override async nextRequest(response: DebugProtocol.NextResponse, args: DebugProtocol.NextArguments, request?: DebugProtocol.Request): Promise<void>
	{
		await this.vice?.step(true);
		this.sendResponse(response);
	}

	protected override async stepInRequest(response: DebugProtocol.StepInResponse, args: DebugProtocol.StepInArguments, request?: DebugProtocol.Request): Promise<void>
	{
		await this.vice?.step(false);
		this.sendResponse(response);
	}

	protected override async stepOutRequest(response: DebugProtocol.StepOutResponse, args: DebugProtocol.StepOutArguments, request?: DebugProtocol.Request): Promise<void>
	{
		await this.vice?.untilReturn();
		this.sendResponse(response);
	}

	protected override async setBreakPointsRequest(response: DebugProtocol.SetBreakpointsResponse, args: DebugProtocol.SetBreakpointsArguments, request?: DebugProtocol.Request): Promise<void>
	{
		if (args.breakpoints && args.source.path)
		{
			const source = args.source.path;
			if (source in this.breakpointsBySource)
			{
				for (const breakpointID of this.breakpointsBySource[source])
				{
					if (breakpointID in this.tracepoints)
					{
						delete this.tracepoints[breakpointID];
					}
					this.vice?.removeBreakpoint(breakpointID);
				}
			}

			this.breakpointsBySource[source] = [];

			response.body = { breakpoints: [] };

			for (const breakpoint of args.breakpoints)
			{
				let responseBreakpoint: DebugProtocol.Breakpoint =
				{
					verified: false,
					source: args.source,
					line: breakpoint.line
				};

				const address = this.debugInfo?.address({ fileName: source, line: breakpoint.line });
				if (address)
				{
					const breakpointID = await this.vice?.setBreakpoint(address, 1, 'exec', breakpoint.condition, !!breakpoint.logMessage);
					if (breakpointID !== undefined)
					{
						this.breakpointsBySource[source].push(breakpointID);

						responseBreakpoint.id = breakpointID;
						responseBreakpoint.verified = true;

						if (breakpoint.logMessage)
						{
							this.tracepoints[breakpointID] = breakpoint.logMessage;
						}
					} else
					{
						responseBreakpoint.reason = 'failed';
					}
				} else
				{
					responseBreakpoint.reason = 'failed';
				}

				response.body.breakpoints.push(responseBreakpoint);
			}
		}

		this.sendResponse(response);
	}

	protected override async setDataBreakpointsRequest(response: DebugProtocol.SetDataBreakpointsResponse, args: DebugProtocol.SetDataBreakpointsArguments, request?: DebugProtocol.Request): Promise<void>
	{
		if (args.breakpoints)
		{
			for (const breakpointID of this.dataBreakpoints)
			{
				this.vice?.removeBreakpoint(breakpointID);
			}

			this.dataBreakpoints = [];

			for (const breakpoint of args.breakpoints)
			{
				let responseBreakpoint: DebugProtocol.Breakpoint =
				{
					verified: false,
				};

				let dataRef: Expression | undefined = undefined;
				if (breakpoint.dataId.startsWith('t'))
				{
					dataRef = this.temporaryDataRefs[parseInt(breakpoint.dataId.substring(1))];
				} else if (breakpoint.dataId.startsWith('p'))
				{
					dataRef = this.dataRefs[parseInt(breakpoint.dataId.substring(1))];
				} else if (breakpoint.dataId.startsWith('a'))
				{
					dataRef = {
						value: parseInt(breakpoint.dataId.substring(1)),
						size: 1,
						literal: false,
						array: false,
						format: ValueFormat.Default
					};
				}

				if (dataRef)
				{
					const breakpointID = await this.vice?.setBreakpoint(dataRef.value, dataRef.size, breakpoint.accessType ?? 'read', breakpoint.condition);
					if (breakpointID !== undefined)
					{
						this.dataBreakpoints.push(breakpointID);

						responseBreakpoint.id = breakpointID;
						responseBreakpoint.verified = true;
					} else
					{
						responseBreakpoint.reason = 'failed';
					}
				} else
				{
					responseBreakpoint.reason = 'failed';
				}
			}
		}

		this.sendResponse(response);
	}

	protected override async dataBreakpointInfoRequest(response: DebugProtocol.DataBreakpointInfoResponse, args: DebugProtocol.DataBreakpointInfoArguments, request?: DebugProtocol.Request): Promise<void>
	{
		if (args.variablesReference === 1)
		{
			return;
		}

		if (args.asAddress)
		{
			const address = parseInt(args.name);
			if (address >=0 && address <= 0xffff)
			{
				response.body = {
					dataId: `a${address.toString()}`,
					description: args.name,
					accessTypes: [ 'read', 'write' ]
				};
			}
		} else if (args.variablesReference)
		{
			const index = parseInt(args.name);
			const address = this.variableRefs[args.variablesReference].address + index;
			response.body = {
				dataId: `a${address.toString()}`,
				description: `${this.variableRefs[args.variablesReference].name}[${index}]`,
				accessTypes: [ 'read', 'write' ]
			};
		} else
		{
			try
			{
				const expr = await parseExpression(args.name, this.debugInfo, this.vice);
				let dataId;
				if (args.frameId)
				{
					dataId = `t${this.temporaryDataRefs.length}`;
					this.temporaryDataRefs.push(expr);
				} else
				{
					dataId = `p${this.dataRefs.length}`;
					this.dataRefs.push(expr);
				}

				response.body = {
					dataId: dataId,
					description: args.name,
					accessTypes: [ 'read', 'write' ]
				};
			}
			catch (e)
			{
				response.success = false;
				response.message = `${e}`;
			}
		}

		this.sendResponse(response);
	}

	protected override async evaluateRequest(response: DebugProtocol.EvaluateResponse, args: DebugProtocol.EvaluateArguments, request?: DebugProtocol.Request): Promise<void>
	{
		try
		{
			const expr = await parseExpression(args.expression, this.debugInfo, this.vice);
			if (!expr.literal)
			{
				const data = await this.vice?.readMemory(expr.value, expr.size);
				if (data)
				{
					if (data.length <= 2 && !expr.array)
					{
						let n = 0;
						if (data.length === 1)
						{
							n = data[0];
						} else
						{
							n = data[0] | (data[1] << 8);
						}
						response.body = {
							result: new ViceValue(n, data.length * 8).toStringWithAddress(expr.value, expr.format),
							variablesReference: 0
						};
					} else
					{
						let variableRef = 0;
						if (args.expression in this.variableRefsByName)
						{
							variableRef = this.variableRefsByName[args.expression];
						} else
						{
							variableRef = this.nextVariableRef++;
						}

						this.variableRefs[variableRef] = { name: args.expression, data: data, address: expr.value, format: expr.format };

						response.body = {
							result: new ViceValue(expr.value, 16).toString(ValueFormat.Mixed),
							variablesReference: variableRef,
							indexedVariables: data.length
						};
					}
				} else
				{
					response.body = {
						result: expr.value.toString() ?? "<undefined>",
						variablesReference: 0
					};
				}
			} else
			{
				let bits = ((expr.value > 65535) || (expr.value < -32768)) ? 32 : (((expr.value > 255) || (expr.value < -128)) ? 16 :8);
				response.body = {
					result: new ViceValue(expr.value, bits).toString(expr.format),
					variablesReference: 0
				};
			}
		}
		catch (e)
		{
			response.success = false;
			response.message = `${e}`;
		}

		this.sendResponse(response);
	}

	protected override async setExpressionRequest(response: DebugProtocol.SetExpressionResponse, args: DebugProtocol.SetExpressionArguments, request?: DebugProtocol.Request): Promise<void>
	{
		try
		{
			const expr = await parseExpression(args.expression, this.debugInfo, this.vice);

			if (expr.literal)
			{
				return;
			}

			if (expr.size <= 2)
			{
				const newValue = ViceValue.fromString(args.value);
				const data: number[] = (expr.size === 1) ? [ newValue.value & 0xff ] : [ newValue.value & 0xff, newValue.value >> 8];
				await this.vice?.writeMemory(expr.value, data);
			}
		}
		catch (e)
		{
			response.success = false;
			response.message =`${e}`;
		}
		this.sendResponse(response);
	}

	protected override async gotoRequest(response: DebugProtocol.GotoResponse, args: DebugProtocol.GotoArguments, request?: DebugProtocol.Request): Promise<void>
	{
		await this.vice?.setRegister("PC", args.targetId);
		this.sendResponse(response);
		this.sendEvent(new StoppedEvent("goto", 1));
	}

	protected override gotoTargetsRequest(response: DebugProtocol.GotoTargetsResponse, args: DebugProtocol.GotoTargetsArguments, request?: DebugProtocol.Request): void
	{
		if (args.source.name)
		{
			const address = this.debugInfo?.address({ fileName: args.source.name, line: args.line });
			if (address !== undefined)
			{
				response.body = {
					targets: [
						{
							id: address,
							label: args.source.name,
							line: args.line
						}
					]
				};
				this.sendResponse(response);
			}
		}
	}

	protected override async customRequest(command: string, response: DebugProtocol.Response, args: any, request?: DebugProtocol.Request): Promise<void>
	{
		switch (command)
		{
			case "save":
			{
				const variable = args.variable as DebugProtocol.Variable;
				if (variable && variable.evaluateName)
				{
					try
					{
						const expr = await parseExpression(variable.evaluateName, this.debugInfo, this.vice);
						if (!expr.literal)
						{
							const data = await this.vice?.readMemory(expr.value, expr.size);
							if (data)
							{
								vscode.window.showSaveDialog(
								{
									title: "Save binary data",
									filters: { "Binary": [ "bin" ] }
								}).then(fileUri =>
								{
									if (fileUri)
									{
										fs.writeFile(fileUri?.fsPath, Buffer.from(data), (err) =>
										{
											if (err)
											{
												throw err;
											}
										});
									}
								});
							}
						}
					}
					catch (e)
					{
						response.success = false;
						response.message = `${e}`;
					}
				}
				break;
			}

			case "history":
			{
				const history = await this.vice?.cpuHistory(args.count);
				if (history)
				{
					var resolvedHistory: ResolvedCPUHistory[] = [];
					for (const h of history)
					{
						const pc = h.registers.find((r) => r.name === "PC");
						if (pc)
						{
							const disassembly = this.vice ? await disassemble(pc.value.value, 1, 0, this.vice, this.debugInfo, false) : undefined;
							const location = this.debugInfo?.sourceLocation(pc.value.value);
							resolvedHistory.push(
							{
								location: location,
								address: pc.value.value,
								history: h,
								instruction: disassembly ? `${disassembly[0].instructionBytes}\t${disassembly[0].instruction}` : "-"
							});
						}
					}

					response.body = resolvedHistory;
					response.success = true;
				} else
				{
					response.success = false;
				}
				break;
			}

			case "invalidated":
				this.sendEvent(new InvalidatedEvent());
				break;
		}

		this.sendResponse(response);
	}

	protected override async readMemoryRequest(response: DebugProtocol.ReadMemoryResponse, args: DebugProtocol.ReadMemoryArguments, request?: DebugProtocol.Request): Promise<void>
	{
		const expr = await parseExpression(args.memoryReference, this.debugInfo, this.vice);
		const address = expr.value + (args.offset || 0);
		const readCount = Math.min(args.count, 0x10000 - address);
		const data = await this.vice?.readMemory(address, args.count);
		if (data)
		{
			response.body = {
				address: `0x${address.toString(16)}`,
				data:  Buffer.from(data).toString('base64'),
				unreadableBytes: (readCount < args.count) ? (args.count - readCount) : undefined
			};
			this.sendResponse(response);
		}
	}

	protected override async writeMemoryRequest(response: DebugProtocol.WriteMemoryResponse, args: DebugProtocol.WriteMemoryArguments, request?: DebugProtocol.Request): Promise<void>
	{
		const expr = await parseExpression(args.memoryReference, this.debugInfo, this.vice);
		const address = expr.value + (args.offset || 0);
		const data = Buffer.from(args.data, 'base64');
		const writeCount = Math.min(data.length, 0x10000 - address);
		if (args.allowPartial || (writeCount === data.length))
		{
			await this.vice?.writeMemory(address, Array.from(new Uint8Array(data)));

			response.body = {
				offset: args.allowPartial ? 0 : undefined,
				bytesWritten: args.allowPartial ? writeCount : undefined
			};
			this.sendResponse(response);
		}
	}

	protected override async disassembleRequest(response: DebugProtocol.DisassembleResponse, args: DebugProtocol.DisassembleArguments, request?: DebugProtocol.Request): Promise<void>
	{
		if (this.vice)
		{
			const expr = await parseExpression(args.memoryReference, this.debugInfo, this.vice);
			const address = expr.value + (args.offset || 0);
			const instructions = await disassemble(address, args.instructionCount, args.instructionOffset ?? 0, this.vice, args.resolveSymbols ? this.debugInfo : null, args.resolveSymbols ?? false);

			for (const i of instructions)
			{
				const sourceLocation = this.debugInfo?.sourceLocation(Number(i.address));
				if (sourceLocation)
				{
					var fileName = sourceLocation.fileName.replace(/^.*[\\/]/, '');
					i.location = {
						name: fileName,
						path: this.convertDebuggerPathToClient(sourceLocation.fileName)
					};
					i.line = sourceLocation.line;
				}
			}

			response.body = {
				instructions: instructions
			};

			this.sendResponse(response);
		}
	}
}

export class ViceCa65DebugAdapterFactory implements vscode.DebugAdapterDescriptorFactory
{
	createDebugAdapterDescriptor(session: vscode.DebugSession, executable: vscode.DebugAdapterExecutable | undefined): vscode.ProviderResult<vscode.DebugAdapterDescriptor>
	{
		return new vscode.DebugAdapterInlineImplementation(new ViceCa65DebugSession());
	}
}

export function activate(context: vscode.ExtensionContext)
{
	context.subscriptions.push(vscode.debug.registerDebugAdapterDescriptorFactory('vice-ca65', new ViceCa65DebugAdapterFactory()));
	context.subscriptions.push(vscode.commands.registerCommand("vice-ca65-debug.saveMemory", (arg) => {
		vscode.debug.activeDebugSession?.customRequest("save", arg);
	}));
	context.subscriptions.push(vscode.window.registerWebviewViewProvider('vice-cpu-history', new CPUHistoryProvider(context.extensionUri)));

	updateDefaultValueFormat();

	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e =>
	{
		if (e.affectsConfiguration("vice-ca65-debug.defaultValueFormat"))
		{
			updateDefaultValueFormat();
		}
	}));
}

export function deactivate() {}
