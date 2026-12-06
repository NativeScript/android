/*
 * File.h
 *
 *  Created on: Jun 24, 2015
 *      Author: gatanasov
 */

#ifndef JNI_FILE_H_
#define JNI_FILE_H_

#include <string>

namespace tns {
class File {
    public:
        /*
         * The whole file in a buffer the caller frees with delete[], or
         * nullptr (length 0) when it cannot be read in full.
         */
        static void* ReadBinary(const std::string& filePath, int& length);
    private:
        static const char* READ_BINARY;
};
}

#endif /* JNI_FILE_H_ */
