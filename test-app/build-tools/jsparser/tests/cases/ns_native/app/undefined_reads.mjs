import { View } from "ns:native/android/android.view";

export const namedImport = View.extend({ undefinedNamedImport() { } });

import * as osNamespace from "ns:native/android/android.os";

export const namespaceMember = osNamespace.Handler.extend({ undefinedNamespaceMember() { } });
