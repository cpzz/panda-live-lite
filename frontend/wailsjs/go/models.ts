export namespace main {
	
	export class DirectoryEntry {
	    name: string;
	    path: string;
	    isDir: boolean;
	    isMarkdown: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DirectoryEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	        this.isDir = source["isDir"];
	        this.isMarkdown = source["isMarkdown"];
	    }
	}
	export class DroppedPath {
	    path: string;
	    isDir: boolean;
	    isMarkdown: boolean;

	    static createFrom(source: any = {}) {
	        return new DroppedPath(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.isDir = source["isDir"];
	        this.isMarkdown = source["isMarkdown"];
	    }
	}
	export class FileStat {
	    size: number;
	    modifiedAt: number;

	    static createFrom(source: any = {}) {
	        return new FileStat(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.size = source["size"];
	        this.modifiedAt = source["modifiedAt"];
	    }
	}

}

