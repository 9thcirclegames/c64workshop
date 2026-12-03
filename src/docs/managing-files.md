# Managing Files

Each workspace is a folder on the server. Select one from the workspace
dropdown, or choose **Open Workspace** from the main menu. The Explorer shows
its files and folders, and the startup file determines what is built.

Choose **New Workspace** to select a language, compiler or assembler, and
build options. These settings and the dropdown category are stored in
`c64workspace.json`. The file is optional for an existing folder. Use
**Workspace Settings** to edit its settings, or **Close Workspace** to leave it.

Built-in tutorials and examples are read-only. You can experiment with them in
memory, but must choose **Duplicate** to keep those edits in a user workspace.

## Importing and exporting files

To download files:

1. Select **File > Export Files** from the menu.
2. Choose an option:
   - **Active source file** — download the file open in the editor.
   - **Compiled program** — download the C64 program, usually a `.prg`.
   - **Current project (.zip)** — download the loaded project files.
   - **Debug symbols** — download symbols for an external debugger, when available.
3. Choose a location and save the file.

To import files, select **Import Files** in the Explorer or File menu. The
files are copied into the selected folder; the originals remain unchanged.
To retrieve files saved by earlier browser-based versions, choose **Download >
Legacy browser files (.zip)**. They are not automatically moved to the server.

## Renaming, deleting, and adding files

The **File** submenu acts on the file in the active editor window:

- **New File…** and **New Folder…** create entries within the workspace.
- **Rename File…** — rename the active source file. If it is the main
  file, the project reloads under the new name.
- **Delete File…** — remove the active file from the project after
  confirming.
- **Set as Startup File** makes the active source file the build entry point.

See [Build Directives](build-directives.md) for how include and linked
files are referenced.

## Sharing projects

You can share playable links and videos (seven-second animated GIFs) with
others. Playable links contain the project code inside the URL, so you
can share your work without storing it remotely. Some browsers may not
support the resulting URL length.

### Sharing a playable link

1. From the menu, select **Share**.
2. Select **Share Playable Link…**.
3. Select **Copy Direct Link** to copy the link, or **Copy IFRAME Tag**
   to copy an embeddable IFRAME snippet.
4. Click **Close**.

### Recording a video

1. From the menu, select **Share**.
2. Select **Record Video…**. The emulator background turns red while
   recording.
3. When the preview appears, right-click it and choose **Save Image
   As…** to save the animated GIF.
4. Click **Close**.

### Making a C64 cassette file

Select **Share &raquo; Make Cassette Audio…** to export the current
C64 program as a `.tap` file.

## Git repositories

A user workspace folder can contain its own `.git` directory. Git metadata is
hidden from the Explorer. Use an external Git client for commits and sync;
the IDE does not run Git commands.
