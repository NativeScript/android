#ifndef ASSETEXTRACTOR_
#define ASSETEXTRACTOR_

#include "JEnv.h"

namespace tns {
class AssetExtractor {
    public:
        static void ExtractAssets(JNIEnv* env, jobject obj, jstring apk, jstring inputDir, jstring outputDir, jboolean _forceOverwrite);

        // Where the metadata of C libraries for this ABI is extracted to, with a
        // trailing slash. `filesPath` is the app's files directory.
        static std::string NativeMetadataDirectory(const std::string& filesPath);

    private:
        static std::string jstringToString(JNIEnv* env, jstring value);
        static void mkdir_rec(const char* dir);
};
}
#endif /* ASSETEXTRACTOR_ */
