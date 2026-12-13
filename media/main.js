(function() {
	const vscode = acquireVsCodeApi();

	const table = document.getElementById("historyBody");
	const historyItems = document.getElementById("historyItems");

	let state = vscode.getState();
	if (!state)
	{
		state = { historyCount: 1000 };
	}

	historyItems.value = state.historyCount;

	vscode.postMessage({ type: "current" });

	window.addEventListener('message', event =>
	{
		const message = event.data;
		switch (message.type)
		{
			case "history":
			{
				state.historyCount = historyItems.value;
				vscode.setState(state);
				refreshTable(message.history);
				break;
			}
		}
	});

	document.querySelector(".refresh-button")?.addEventListener("click", () =>
	{
		vscode.postMessage({ type: "refresh", count: historyItems.value });
	});

	table.addEventListener("click", (e) =>
	{
		const row = e.target.parentNode;
		const file = row.children[1].innerText;
		const line = row.children[2].innerText;
		if (file !== "-")
		{
			vscode.postMessage({ type: "goto", file: file, line: Number(line) });
		}
	});

	function refreshTable(history)
	{
		table.innerHTML = "";

		for (const h of history)
		{
			const row = table.insertRow();

			const address = row.insertCell(0);
			address.innerHTML = `$${h.address.toString(16).padStart(4, '0')}`;

			const file = row.insertCell(1);
			file.innerHTML = h.location ? h.location.fileName : "-";

			const line = row.insertCell(2);
			line.innerHTML = h.location ? h.location.line : "-";

			const aRegister = h.history.registers.find((x) => x.name === "A");
			const xRegister = h.history.registers.find((x) => x.name === "X");
			const yRegister = h.history.registers.find((x) => x.name === "Y");
			const flagsRegister = h.history.registers.find((x) => x.name === "FL");

			const a = row.insertCell(3);
			a.innerHTML = aRegister ? `$${aRegister.value.value.toString(16).padStart(2, '0')}` : '-';

			const x = row.insertCell(4);
			x.innerHTML = xRegister ? `$${xRegister.value.value.toString(16).padStart(2, '0')}` : '-';

			const y = row.insertCell(5);
			y.innerHTML = yRegister ? `$${yRegister.value.value.toString(16).padStart(2, '0')}` : '-';

			const flags = row.insertCell(6);
			flags.innerHTML = flagsRegister ? `${flagsRegister.value.value & 0x80 ? 'N' : '-'}${flagsRegister.value.value & 0x40 ? 'V' : '-'}-${flagsRegister.value.value & 0x10 ? 'B' : '-'}${flagsRegister.value.value & 0x08 ? 'D' : '-'}${flagsRegister.value.value & 0x04 ? 'I' : '-'}${flagsRegister.value.value & 0x02 ? 'Z' : '-'}${flagsRegister.value.value & 0x01 ? 'C' : '-'}` : '-';

			const instruction = row.insertCell(7);
			instruction.innerHTML = h.instruction;
		}

		if (table.rows.length)
		{
			const rowPos = table.rows[table.rows.length - 1].getBoundingClientRect();
			table.parentElement.parentElement.scrollTop = rowPos.top;
		}
	}
}());
